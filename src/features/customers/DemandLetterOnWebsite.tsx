import { useEffect, useId, useRef, useState } from "react";
import {
  ApiError,
  setPlotAllotmentLetterOnWebsite,
  setPlotDemandLetterOnWebsite,
  type ApiCustomerPlot,
} from "../../lib/api";
import { formatDate } from "../../lib/format";

/** Backend error codes for the setting, worded for the admin. */
const ERRORS: Record<string, string> = {
  plot_not_found: "This plot doesn't belong to this customer.",
  booking_not_active: "This plot's booking was rejected or cancelled, so its letter can't be shown on the website.",
};

type Letter = "demand" | "allotment";

const SAVE: Record<Letter, typeof setPlotDemandLetterOnWebsite> = {
  demand: setPlotDemandLetterOnWebsite,
  allotment: setPlotAllotmentLetterOnWebsite,
};

interface Props {
  accessToken: string;
  customerId: string;
  plot: ApiCustomerPlot;
  onSaved: (plot: ApiCustomerPlot) => void;
}

/**
 * The fields one letter's setting owns. Only these are taken from the server's answer: the plot it
 * sends back was read when this save started, so its other letter's setting may already be older
 * than one saved meanwhile.
 */
function savedFields(saved: ApiCustomerPlot, letter: Letter): Partial<ApiCustomerPlot> {
  return letter === "demand"
    ? { demand_letter_on_website: saved.demand_letter_on_website }
    : {
        allotment_letter_on_website: saved.allotment_letter_on_website,
        allotment_letter_issued_on: saved.allotment_letter_issued_on,
      };
}

/** The setting's own value for the plot; undefined on an older backend that doesn't send it. */
function valueOf(plot: ApiCustomerPlot, letter: Letter) {
  return letter === "demand" ? plot.demand_letter_on_website : plot.allotment_letter_on_website;
}

/** What the admin is told under the dropdown once it is saved. */
function hint(plot: ApiCustomerPlot, letter: Letter, shown: boolean) {
  if (letter === "demand") {
    if (!shown) return "Download is disabled on the customer's website.";
    return plot.demand_letter_available ? null : "The customer can download it once its prices are entered.";
  }
  if (!shown) return "Hidden from the customer's website.";
  return plot.allotment_letter_issued_on ? `Dated ${formatDate(plot.allotment_letter_issued_on)}.` : null;
}

/**
 * "Show <letter> letter on website: Yes / No" for one plot: whether the customer can download this
 * plot's demand or allotment letter from their website account. Each plot, and each letter, has its
 * own setting. Not shown on an older backend that doesn't send it.
 */
function LetterOnWebsite({ letter, accessToken, customerId, plot, onSaved }: Props & { letter: Letter }) {
  const id = useId();
  // The value being saved, shown until the server answers.
  const [saving, setSaving] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // The plot as the page shows it now, so an answer is merged into the latest copy.
  const latest = useRef(plot);
  useEffect(() => {
    latest.current = plot;
  }, [plot]);

  const current = valueOf(plot, letter);
  if (typeof current !== "boolean") return null;
  const shown = saving ?? current;
  const place = plot.unit_number ? `plot ${plot.unit_number}` : "this plot";
  const label = `Show ${letter} letter on website`;
  const note = hint(plot, letter, shown);

  async function change(value: boolean) {
    if (saving !== null || value === current) return;
    setSaving(value);
    setError(null);
    try {
      const saved = await SAVE[letter](accessToken, customerId, plot.document_id, value);
      if (mounted.current) onSaved({ ...latest.current, ...savedFields(saved, letter) });
    } catch (err) {
      if (!mounted.current) return;
      setError(
        (err instanceof ApiError && ((err.code && ERRORS[err.code]) || err.message)) ||
          "The setting could not be saved. Please try again."
      );
    } finally {
      if (mounted.current) setSaving(null);
    }
  }

  return (
    <div className="flex max-w-xs flex-col items-end gap-1 text-right">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-xs text-text-muted">
          {label}
        </label>
        <select
          id={id}
          aria-label={`${label} for ${place}`}
          value={shown ? "yes" : "no"}
          disabled={saving !== null}
          onChange={(e) => void change(e.target.value === "yes")}
          className="rounded-lg border border-border bg-surface px-2 py-1 text-xs font-semibold text-text focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/20 disabled:opacity-60"
        >
          <option value="no">No</option>
          <option value="yes">Yes</option>
        </select>
      </div>
      {saving !== null ? (
        <span role="status" className="text-xs text-text-muted">
          Saving...
        </span>
      ) : error ? (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      ) : (
        note && <span className="text-xs text-text-muted">{note}</span>
      )}
    </div>
  );
}

/** Whether the customer can download this plot's demand letter from their website account. */
export function DemandLetterOnWebsite(props: Props) {
  return <LetterOnWebsite letter="demand" {...props} />;
}

/**
 * Whether the customer can download this plot's allotment letter from their website account. The
 * first Yes dates the letter; that date is kept.
 */
export function AllotmentLetterOnWebsite(props: Props) {
  return <LetterOnWebsite letter="allotment" {...props} />;
}
