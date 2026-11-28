import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ApiCustomerActivity, type CustomerActivityPage } from "../../lib/api";
import { CustomerActivity } from "./CustomerActivity";

const listCustomerActivity = vi.fn();
vi.mock("../../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/api")>()),
  listCustomerActivity: (...args: unknown[]) => listCustomerActivity(...args),
}));

function entry(overrides: Partial<ApiCustomerActivity> = {}): ApiCustomerActivity {
  return {
    id: "e1",
    event_type: "demand_letter.downloaded",
    category: "demand_letter",
    outcome: "success",
    actor_type: "customer",
    actor_id: "C04217",
    actor_name: null,
    entity_type: "document",
    entity_id: "doc-1",
    message: "Downloaded the demand letter for Suraksha Enclave B-12",
    details: { project: "Suraksha Enclave", unit_number: "B-12", channel: "website" },
    ip_address: "203.0.113.7",
    user_agent: "Mozilla/5.0 Chrome/131.0",
    request_id: "req-1",
    occurred_at: "2026-11-28T09:41:12.512000+00:00",
    ...overrides,
  };
}

function page(items: ApiCustomerActivity[], next_cursor: string | null = null): CustomerActivityPage {
  return { items, next_cursor };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderCard() {
  return render(
    <CustomerActivity
      accessToken="token"
      customerId="C04217"
      createdAt="2026-11-05T15:35:10.000000+00:00"
      lastActivityAt="2026-11-28T09:41:12.512000+00:00"
    />
  );
}

const lastCallParams = () => listCustomerActivity.mock.calls.at(-1)?.[2];

beforeEach(() => {
  listCustomerActivity.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CustomerActivity", () => {
  it("shows each entry: its message, who did it and when (in IST), newest first", async () => {
    listCustomerActivity.mockResolvedValue(
      page([
        entry(),
        entry({
          id: "e2",
          event_type: "payment_plan.terms_changed",
          category: "payment_plan",
          actor_type: "admin",
          actor_id: "DV1023",
          actor_name: "Priya Sharma",
          message: "Payment plan changed PP1 → PP2 for Suraksha Enclave B-12",
          details: {
            plot: "Suraksha Enclave B-12",
            changes: {
              payment_plan: { from: "PP1", to: "PP2" },
              total: { from: 1250000, to: 1300000 },
              demand_letter_on_website: { from: false, to: true },
            },
          },
          occurred_at: "2026-11-28T08:12:47.100000+00:00",
        }),
        entry({ id: "e3", actor_type: "system", actor_id: "razorpay_webhook", message: "Payment of ₹2,50,000 received" }),
      ])
    );
    renderCard();

    const list = await screen.findByRole("list", { name: "Customer activity" });
    const rows = within(list).getAllByRole("listitem").filter((li) => li.parentElement === list);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Downloaded the demand letter for Suraksha Enclave B-12");
    expect(rows[0]).toHaveTextContent("by customer · 28 Nov 2026, 3:11 pm");
    expect(rows[1]).toHaveTextContent("by Priya Sharma · 28 Nov 2026, 1:42 pm");
    expect(rows[2]).toHaveTextContent("automatic");

    const changes = within(rows[1]).getByRole("list", { name: "Changes" });
    expect(changes).toHaveTextContent("Payment plan: PP1 → PP2");
    expect(changes).toHaveTextContent("Total: 12,50,000 → 13,00,000");
    expect(changes).toHaveTextContent("Demand letter on website: No → Yes");

    expect(listCustomerActivity).toHaveBeenCalledTimes(1);
    expect(listCustomerActivity).toHaveBeenCalledWith("token", "C04217", expect.objectContaining({ limit: 20 }));
    expect(lastCallParams().cursor).toBeUndefined();
  });

  it("shows the card's two times in IST", async () => {
    listCustomerActivity.mockResolvedValue(page([]));
    renderCard();
    expect(screen.getByText("Last activity").nextSibling).toHaveTextContent("28 Nov 2026, 3:11 pm");
    expect(screen.getByText("Customer record created").nextSibling).toHaveTextContent("5 Nov 2026, 9:05 pm");
    expect(await screen.findByText("No activity yet.")).toBeInTheDocument();
  });

  it("marks a failed attempt, and keeps where it came from behind Details", async () => {
    listCustomerActivity.mockResolvedValue(
      page([
        entry({
          event_type: "auth.login",
          category: "auth",
          outcome: "failure",
          message: "Login failed (invalid_credentials)",
          details: { reason: "invalid_credentials", channel: "website" },
          request_id: "d0e1f2a3",
        }),
      ])
    );
    renderCard();

    const row = (await screen.findByText(/Login failed/)).closest("li")!;
    expect(within(row).getByText("Failed")).toBeInTheDocument();
    const details = within(row).getByText("Details").closest("details")!;
    expect(details).not.toHaveAttribute("open");
    await userEvent.click(within(row).getByText("Details"));
    expect(details).toHaveAttribute("open");
    expect(details).toHaveTextContent("IP address203.0.113.7");
    expect(details).toHaveTextContent("BrowserMozilla/5.0 Chrome/131.0");
    expect(details).toHaveTextContent("Request IDd0e1f2a3");
    expect(details).toHaveTextContent("Reasoninvalid_credentials");
  });

  it("shows what people typed as text, never as HTML, and an event it has never seen", async () => {
    listCustomerActivity.mockResolvedValue(
      page([
        entry({
          event_type: "loyalty.points_added",
          category: "loyalty",
          actor_type: "admin",
          actor_id: "DV7",
          actor_name: null,
          message: 'Note: <img src=x onerror="alert(1)"><b>bold</b>',
          details: { note: "<script>x</script>", nested: { a: 1 }, empty: null },
          ip_address: null,
          user_agent: null,
          request_id: null,
        }),
      ])
    );
    const { container } = renderCard();

    const row = (await screen.findByText(/Note: <img/)).closest("li")!;
    expect(container.querySelector("img, b, script")).toBeNull();
    expect(row).toHaveTextContent("by DV7");
    expect(row).toHaveTextContent('Note<script>x</script>');
    expect(row).toHaveTextContent('Nested{"a":1}');
    expect(row).not.toHaveTextContent("Empty");
    expect(row).not.toHaveTextContent("IP address");
    expect(row).not.toHaveTextContent("Browser");
  });

  it("loads older entries with the cursor, as is, and the same filters, until there are none", async () => {
    listCustomerActivity
      .mockResolvedValueOnce(page([entry({ id: "a" })], "CURSOR+/=="))
      .mockResolvedValueOnce(page([entry({ id: "b", message: "Older one" })], null));
    renderCard();
    await screen.findByText(/Downloaded the demand letter/);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));

    expect(await screen.findByText("Older one")).toBeInTheDocument();
    expect(screen.getByText(/Downloaded the demand letter/)).toBeInTheDocument();
    expect(lastCallParams()).toEqual(expect.objectContaining({ limit: 20, cursor: "CURSOR+/==" }));
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("keeps a filter on every page, and starts again from the newest page when it changes", async () => {
    listCustomerActivity
      .mockResolvedValueOnce(page([entry({ id: "a", message: "First all" })], "c1"))
      .mockResolvedValueOnce(page([entry({ id: "b", message: "Admin newest", actor_type: "admin" })], "c2"))
      .mockResolvedValueOnce(page([entry({ id: "c", message: "Admin older", actor_type: "admin" })], null));
    renderCard();
    await screen.findByText("First all");

    await userEvent.click(screen.getByRole("button", { name: "By admin" }));
    expect(await screen.findByText("Admin newest")).toBeInTheDocument();
    expect(screen.queryByText("First all")).not.toBeInTheDocument();
    expect(lastCallParams()).toEqual(expect.objectContaining({ actor_type: "admin" }));
    expect(lastCallParams().cursor).toBeUndefined();
    expect(screen.getByRole("button", { name: "By admin" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Admin older")).toBeInTheDocument();
    expect(lastCallParams()).toEqual(expect.objectContaining({ actor_type: "admin", cursor: "c2" }));
  });

  it("sends Failures as outcome=failure", async () => {
    listCustomerActivity.mockResolvedValue(page([]));
    renderCard();
    await screen.findByText("No activity yet.");
    await userEvent.click(screen.getByRole("button", { name: "Failures" }));
    expect(await screen.findByText("No activity matches these filters.")).toBeInTheDocument();
    expect(lastCallParams()).toEqual(expect.objectContaining({ outcome: "failure" }));
    expect(lastCallParams().actor_type).toBeUndefined();
  });

  it("never shows a page that arrives for a filter no longer chosen", async () => {
    const slow = deferred<CustomerActivityPage>();
    listCustomerActivity
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(page([entry({ id: "f", message: "A failure" })]));
    renderCard();

    await userEvent.click(screen.getByRole("button", { name: "Failures" }));
    expect(await screen.findByText("A failure")).toBeInTheDocument();
    slow.resolve(page([entry({ id: "x", message: "Everything, late" })], "late-cursor"));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("Everything, late")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("drops an older page that arrives after the filter changed", async () => {
    const older = deferred<CustomerActivityPage>();
    listCustomerActivity
      .mockResolvedValueOnce(page([entry({ id: "a", message: "All newest" })], "c1"))
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(page([entry({ id: "b", message: "Admin only" })], "admin-c1"));
    renderCard();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(screen.getByRole("button", { name: "Loading..." })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "By admin" }));
    expect(await screen.findByText("Admin only")).toBeInTheDocument();
    // The new list's own button, not the old list's request still running.
    expect(screen.getByRole("button", { name: "Load more" })).toBeEnabled();

    older.resolve(page([entry({ id: "z", message: "All older, late" })]));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("All older, late")).not.toBeInTheDocument();
  });

  it("filters by IST calendar days, and asks for a range the right way round before sending it", async () => {
    listCustomerActivity.mockResolvedValue(page([]));
    renderCard();
    await screen.findByText("No activity yet.");

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-11-01" } });
    await waitFor(() => expect(lastCallParams()).toEqual(expect.objectContaining({ from: "2026-11-01" })));
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-11-28" } });
    await waitFor(() =>
      expect(lastCallParams()).toEqual(expect.objectContaining({ from: "2026-11-01", to: "2026-11-28" }))
    );
    await screen.findByText("No activity matches these filters.");

    const calls = listCustomerActivity.mock.calls.length;
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-11-29" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("The From date is after the To date.");
    expect(listCustomerActivity).toHaveBeenCalledTimes(calls);

    await userEvent.click(screen.getByRole("button", { name: "Clear dates" }));
    await waitFor(() => expect(lastCallParams().from).toBeUndefined());
    expect(lastCallParams().to).toBeUndefined();
  });

  it("starts again from the newest page when the server refuses the cursor", async () => {
    listCustomerActivity
      .mockResolvedValueOnce(page([entry({ id: "a", message: "Newest" })], "damaged"))
      .mockRejectedValueOnce(new ApiError(400, "invalid_cursor", "invalid_cursor"))
      .mockResolvedValueOnce(page([entry({ id: "a", message: "Newest again" })], null));
    renderCard();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));

    expect(await screen.findByText("Newest again")).toBeInTheDocument();
    expect(listCustomerActivity).toHaveBeenCalledTimes(3);
    expect(lastCallParams().cursor).toBeUndefined();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps what is shown when an older page fails, and can try it again", async () => {
    listCustomerActivity
      .mockResolvedValueOnce(page([entry({ id: "a", message: "Newest" })], "c1"))
      .mockRejectedValueOnce(new ApiError(500, "internal_error", "internal_error"))
      .mockResolvedValueOnce(page([entry({ id: "b", message: "Older" })], null));
    renderCard();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load activity.");
    expect(screen.getByText("Newest")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Older")).toBeInTheDocument();
    expect(lastCallParams().cursor).toBe("c1");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    [new ApiError(400, "invalid_date_range", "invalid_date_range"), "Pick a range of one year or less.", false],
    [new ApiError(404, "customer_not_found", "customer_not_found"), "Customer not found.", false],
    [new ApiError(503, "activity_log_unavailable", "activity_log_unavailable"), "Activity isn't available yet.", true],
    [new ApiError(404, "Not Found", "Not Found"), "Activity isn't available yet.", true],
    [new ApiError(500, "internal_error", "internal_error"), "Couldn't load activity.", true],
    [new TypeError("Failed to fetch"), "Couldn't load activity.", true],
  ])("explains %s", async (error, message, canRetry) => {
    listCustomerActivity.mockRejectedValueOnce(error).mockResolvedValueOnce(page([entry({ message: "Back" })]));
    renderCard();

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    const retry = screen.queryByRole("button", { name: "Retry" });
    if (!canRetry) {
      expect(retry).not.toBeInTheDocument();
      return;
    }
    await userEvent.click(retry!);
    expect(await screen.findByText("Back")).toBeInTheDocument();
  });

  it("logs a refused parameter (a bug in the panel) and shows a generic error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const validation = [{ type: "less_than_equal", loc: ["query", "limit"], msg: "Input should be less than or equal to 100" }];
    listCustomerActivity.mockRejectedValueOnce(new ApiError(422, "limit: too big", "less_than_equal", validation));
    renderCard();

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load activity.");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("Customer activity"), validation);
  });

  it("names an admin by id when their name is gone, and has no actions on an entry", async () => {
    listCustomerActivity.mockResolvedValue(
      page([entry({ actor_type: "admin", actor_id: "DV1023", actor_name: null, message: "Booking approved" })])
    );
    renderCard();
    const row = (await screen.findByText("Booking approved")).closest("li")!;
    expect(row).toHaveTextContent("by DV1023");
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  });
});
