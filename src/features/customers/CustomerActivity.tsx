import { Fragment, useCallback, useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import clsx from "clsx";
import {
  IconActivity,
  IconBookings,
  IconFile,
  IconLock,
  IconPaymentPlans,
  IconRefunds,
  IconRupee,
  IconShield,
  IconUser,
  IconVisits,
} from "../../components/layout/icons";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import {
  ApiError,
  listCustomerActivity,
  type ApiCustomerActivity,
  type CustomerActivityParams,
} from "../../lib/api";
import { formatDateTime, istDateISO } from "../../lib/format";

const PAGE_SIZE = 20;

type FilterId = "all" | "customer" | "admin" | "failure";

const FILTERS: { id: FilterId; label: string; params: CustomerActivityParams }[] = [
  { id: "all", label: "All", params: {} },
  { id: "customer", label: "By customer", params: { actor_type: "customer" } },
  { id: "admin", label: "By admin", params: { actor_type: "admin" } },
  { id: "failure", label: "Failures", params: { outcome: "failure" } },
];

/** The row's icon. A category not listed here (a new one) gets the generic icon. */
const CATEGORY_ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  account: IconUser,
  auth: IconLock,
  payment: IconRupee,
  booking: IconBookings,
  kyc: IconShield,
  document: IconFile,
  demand_letter: IconFile,
  allotment_letter: IconFile,
  payment_plan: IconPaymentPlans,
  refund: IconRefunds,
  visit: IconVisits,
};

interface Failure {
  message: string;
  /** Whether trying the same request again can help. */
  retry: boolean;
}

const GENERIC_FAILURE: Failure = { message: "Couldn't load activity.", retry: true };

function describeFailure(err: unknown): Failure {
  if (!(err instanceof ApiError)) return GENERIC_FAILURE;
  if (err.code === "invalid_date_range") return { message: "Pick a range of one year or less.", retry: false };
  if (err.code === "customer_not_found") return { message: "Customer not found.", retry: false };
  // 404 without customer_not_found: a backend that doesn't have the activity log yet.
  if (err.code === "activity_log_unavailable" || err.status === 404) {
    return { message: "Activity isn't available yet.", retry: true };
  }
  if (err.status === 422) {
    // The panel sent a parameter the API refuses: a bug here, not something the admin can fix.
    console.error("Customer activity: the request was refused", err.validationErrors ?? err.message);
    return { message: "Couldn't load activity.", retry: false };
  }
  return GENERIC_FAILURE;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** "demand_letter_on_website" -> "Demand letter on website" */
function fieldLabel(key: string): string {
  const words = key.replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}

/** Any value as plain text. */
function valueText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return value.toLocaleString("en-IN");
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

interface Change {
  field: string;
  from: string;
  to: string;
}

/** An admin's edit: details.changes is {field: {from, to}}. Anything else isn't a change list. */
function readChanges(details: Record<string, unknown> | null): Change[] | null {
  const changes = details?.changes;
  if (!isRecord(changes)) return null;
  const list: Change[] = [];
  for (const [field, change] of Object.entries(changes)) {
    if (!isRecord(change) || !("from" in change || "to" in change)) return null;
    list.push({ field: fieldLabel(field), from: valueText(change.from), to: valueText(change.to) });
  }
  return list;
}

function actorLabel(entry: ApiCustomerActivity): string {
  const who = entry.actor_name || entry.actor_id;
  switch (entry.actor_type) {
    case "customer":
      return "by customer";
    case "admin":
      return `by ${who || "an admin"}`;
    case "system":
      return "automatic";
    case "broker":
      return who ? `by channel partner ${who}` : "by a channel partner";
    default:
      return who ? `by ${who}` : "";
  }
}

function ActivityRow({ entry, last }: { entry: ApiCustomerActivity; last: boolean }) {
  const Icon = CATEGORY_ICONS[entry.category] ?? IconActivity;
  const failed = entry.outcome === "failure";
  const details = isRecord(entry.details) ? entry.details : null;
  const changes = readChanges(details);
  const actor = actorLabel(entry);

  // Behind the "Details" expander: the event's other keys (whatever they are), then where it came from.
  const extra: [string, string][] = [];
  for (const [key, value] of Object.entries(details ?? {})) {
    if (key === "changes" && changes) continue;
    if (value === null || value === undefined || value === "") continue;
    extra.push([fieldLabel(key), valueText(value)]);
  }
  if (entry.ip_address) extra.push(["IP address", entry.ip_address]);
  if (entry.user_agent) extra.push(["Browser", entry.user_agent]);
  if (entry.request_id) extra.push(["Request ID", entry.request_id]);

  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={clsx(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
            failed ? "bg-danger-bg text-danger" : "bg-surface-muted text-text-muted"
          )}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        {!last && <span className="mt-1 w-px flex-1 bg-border" />}
      </div>
      <div className="min-w-0 flex-1 pb-4">
        <p className="break-words text-sm font-semibold text-text">
          {failed && (
            <span className="mr-2 rounded bg-danger-bg px-1.5 py-0.5 text-[11px] font-semibold text-danger">Failed</span>
          )}
          {entry.message}
        </p>
        <p className="mt-0.5 text-xs text-text-muted">
          {actor && <>{actor} · </>}
          <time dateTime={entry.occurred_at}>{formatDateTime(entry.occurred_at)}</time>
        </p>
        {changes && changes.length > 0 && (
          <ul className="mt-1.5 space-y-0.5 text-xs text-text" aria-label="Changes">
            {changes.map((change) => (
              <li key={change.field} className="break-words">
                <span className="text-text-muted">{change.field}:</span> {change.from} → {change.to}
              </li>
            ))}
          </ul>
        )}
        {extra.length > 0 && (
          <details className="mt-1.5 text-xs">
            <summary className="cursor-pointer select-none text-text-muted hover:text-text">Details</summary>
            <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {extra.map(([label, value], i) => (
                <Fragment key={`${i}-${label}`}>
                  <dt className="text-text-muted">{label}</dt>
                  <dd className="min-w-0 break-all text-text">{value}</dd>
                </Fragment>
              ))}
            </dl>
          </details>
        )}
      </div>
    </li>
  );
}

function FailureNotice({ failure, onRetry }: { failure: Failure; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-danger/30 bg-danger-bg p-3 text-sm text-danger">
      <span className="min-w-0 flex-1">{failure.message}</span>
      {failure.retry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

interface CustomerActivityProps {
  accessToken: string;
  customerId: string;
  /** When the account was created (the customer record's own time). */
  createdAt: string | null | undefined;
  /** The customer's own latest successful action. */
  lastActivityAt: string | null | undefined;
}

/**
 * The customer page's Activity card: everything the customer did on the website, and everything an
 * admin or the system did for them, newest first, a page at a time. Read-only: entries can't be
 * edited or deleted. Mount with key={customerId}.
 */
export function CustomerActivity({ accessToken, customerId, createdAt, lastActivityAt }: CustomerActivityProps) {
  const [filter, setFilter] = useState<FilterId>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [items, setItems] = useState<ApiCustomerActivity[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailure, setMoreFailure] = useState<Failure | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Bumped whenever the list starts again (a filter changes, a reload, unmount): a page that
  // arrives for an earlier list is dropped, so pages of different filters never mix.
  const generation = useRef(0);

  const rangeBackwards = Boolean(from && to && from > to);
  const filtered = filter !== "all" || Boolean(from) || Boolean(to);

  // The same filters on every page of one list.
  const queryFor = useCallback(
    (cursor?: string): CustomerActivityParams => ({
      limit: PAGE_SIZE,
      ...FILTERS.find((f) => f.id === filter)?.params,
      from: from || undefined,
      to: to || undefined,
      cursor,
    }),
    [filter, from, to]
  );

  useEffect(() => {
    const gen = generation.current;
    setItems([]);
    setNextCursor(null);
    setLoadingMore(false);
    setMoreFailure(null);
    if (rangeBackwards) {
      setLoading(false);
      setFailure({ message: "The From date is after the To date.", retry: false });
      return () => {
        generation.current++;
      };
    }
    setLoading(true);
    setFailure(null);
    listCustomerActivity(accessToken, customerId, queryFor())
      .then((page) => {
        if (gen !== generation.current) return;
        setItems(page.items);
        setNextCursor(page.next_cursor);
      })
      .catch((err) => {
        if (gen !== generation.current) return;
        setFailure(describeFailure(err));
      })
      .finally(() => {
        if (gen === generation.current) setLoading(false);
      });
    return () => {
      generation.current++;
    };
  }, [accessToken, customerId, queryFor, rangeBackwards, reloadKey]);

  const loadMore = () => {
    if (!nextCursor || loadingMore) return;
    const gen = generation.current;
    setLoadingMore(true);
    setMoreFailure(null);
    listCustomerActivity(accessToken, customerId, queryFor(nextCursor))
      .then((page) => {
        if (gen !== generation.current) return;
        setItems((current) => {
          const shown = new Set(current.map((item) => item.id));
          return [...current, ...page.items.filter((item) => !shown.has(item.id))];
        });
        setNextCursor(page.next_cursor);
        setLoadingMore(false);
      })
      .catch((err) => {
        if (gen !== generation.current) return;
        setLoadingMore(false);
        // A cursor the server no longer accepts: start again from the newest page.
        if (err instanceof ApiError && err.code === "invalid_cursor") {
          setReloadKey((k) => k + 1);
          return;
        }
        setMoreFailure(describeFailure(err));
      });
  };

  const today = istDateISO();

  return (
    <Card className="p-5">
      <h3 className="mb-4 text-sm font-bold text-text">Activity</h3>

      <dl className="mb-4 grid grid-cols-1 gap-3 text-sm">
        <div>
          <dt className="text-xs text-text-muted">Last activity</dt>
          <dd className="font-medium text-text">{formatDateTime(lastActivityAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-text-muted">Customer record created</dt>
          <dd className="font-medium text-text">{formatDateTime(createdAt)}</dd>
        </div>
      </dl>

      <div className="mb-4 space-y-3 border-t border-border pt-4">
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={clsx(
                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                filter === f.id
                  ? "border-ink bg-ink text-white"
                  : "border-border bg-surface text-text-muted hover:bg-surface-muted hover:text-text"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="flex min-w-0 flex-col gap-1 text-text-muted">
            From
            <input
              type="date"
              value={from}
              max={today}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full min-w-0 rounded-lg border border-border bg-surface px-2 py-1 text-xs text-text"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-text-muted">
            To
            <input
              type="date"
              value={to}
              max={today}
              onChange={(e) => setTo(e.target.value)}
              className="w-full min-w-0 rounded-lg border border-border bg-surface px-2 py-1 text-xs text-text"
            />
          </label>
        </div>
        {(from || to) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setFrom("");
              setTo("");
            }}
          >
            Clear dates
          </Button>
        )}
      </div>

      {loading && (
        <p role="status" className="py-4 text-center text-sm text-text-muted">
          Loading activity...
        </p>
      )}

      {!loading && failure && <FailureNotice failure={failure} onRetry={() => setReloadKey((k) => k + 1)} />}

      {!loading && !failure && items.length === 0 && (
        <p className="py-4 text-center text-sm text-text-muted">
          {filtered ? "No activity matches these filters." : "No activity yet."}
        </p>
      )}

      {!loading && !failure && items.length > 0 && (
        // Scrolls inside the card, so a long history never pushes the rest of the column away.
        <div className="-mr-2 max-h-[36rem] overflow-y-auto pr-2">
          <ol aria-label="Customer activity">
            {items.map((entry, i) => (
              <ActivityRow key={entry.id} entry={entry} last={i === items.length - 1 && !nextCursor} />
            ))}
          </ol>
          {moreFailure && <FailureNotice failure={moreFailure} onRetry={loadMore} />}
          {nextCursor && (
            <div className="mt-2 flex justify-center">
              <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading..." : "Load more"}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
