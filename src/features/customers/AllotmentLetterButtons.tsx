import { useEffect, useRef, useState } from "react";
import { DocumentPreviewModal, type DocumentPreview } from "../../components/DocumentPreviewModal";
import { Button } from "../../components/ui/Button";
import { ApiError, downloadPlotAllotmentLetter, type ApiCustomerPlot } from "../../lib/api";
import { saveBlob } from "../../lib/download";

const ERRORS: Record<string, string> = {
  plot_not_found: "This plot doesn't belong to this customer.",
};

function errorText(err: unknown, fallback: string) {
  if (err instanceof ApiError) return (err.code && ERRORS[err.code]) || err.message || fallback;
  return fallback;
}

interface Letter {
  blob: Blob;
  filename: string;
}

/**
 * "View allotment letter" / "Download allotment letter" for one plot: the same PDF the customer
 * gets, whether or not it is shown on their website. Dated the day it was first shown there, today
 * until then. Not shown on an older backend that has no allotment letter for the plot.
 *
 * The server logs every request as an admin download, so the letter is fetched once and reused by
 * View and Download until the plot changes (its date or plan may then be different).
 */
export function AllotmentLetterButtons({
  accessToken,
  customerId,
  plot,
}: {
  accessToken: string;
  customerId: string;
  plot: ApiCustomerPlot;
}) {
  const [busy, setBusy] = useState<"view" | "download" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<DocumentPreview | null>(null);
  // The letter last fetched, and the plot it was fetched for.
  const fetched = useRef<{ plot: ApiCustomerPlot; letter: Letter } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  if (typeof plot.allotment_letter_on_website !== "boolean") return null;
  const fallbackName = `Allotment-Letter-${plot.unit_number ?? plot.document_id}.pdf`;
  const place = plot.unit_number ? ` for plot ${plot.unit_number}` : "";

  async function letter(): Promise<Letter> {
    if (fetched.current?.plot === plot) return fetched.current.letter;
    const { blob, filename } = await downloadPlotAllotmentLetter(accessToken, customerId, plot.document_id);
    const result = { blob, filename: filename ?? fallbackName };
    fetched.current = { plot, letter: result };
    return result;
  }

  async function view() {
    if (busy) return;
    setBusy("view");
    setError(null);
    setPreview({ title: "Allotment Letter", blob: null, filename: fallbackName, error: null });
    try {
      const { blob, filename } = await letter();
      // The admin may have closed the preview while it loaded.
      if (mounted.current) setPreview((p) => p && { ...p, blob, filename });
    } catch (err) {
      const message = errorText(err, "The allotment letter could not be opened. Please try again.");
      if (mounted.current) setPreview((p) => p && { ...p, error: message });
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  async function download() {
    if (busy) return;
    setBusy("download");
    setError(null);
    try {
      const { blob, filename } = await letter();
      saveBlob(blob, filename);
    } catch (err) {
      if (mounted.current) setError(errorText(err, "The allotment letter could not be downloaded. Please try again."));
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" disabled={busy !== null} onClick={view} aria-label={`View allotment letter${place}`}>
        {busy === "view" ? "Opening..." : "View allotment letter"}
      </Button>
      <Button size="sm" disabled={busy !== null} onClick={download} aria-label={`Download allotment letter${place}`}>
        {busy === "download" ? "Preparing..." : "Download allotment letter"}
      </Button>
      {error && (
        <p role="alert" className="w-full text-sm text-danger">
          {error}
        </p>
      )}
      <DocumentPreviewModal preview={preview} onClose={() => setPreview(null)} />
    </>
  );
}
