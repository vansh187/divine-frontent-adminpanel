import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { Avatar } from "../../components/ui/Avatar";
import { BackLink } from "../../components/ui/BackLink";
import { Card } from "../../components/ui/Card";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { ApiError, listCustomers, type ApiCustomer, type ApiCustomerDetail } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime } from "../../lib/format";
import { CustomerActivity } from "./CustomerActivity";
import { CustomerPaymentPlans } from "./CustomerPaymentPlans";
import { customerSourceLabel } from "./customerSource";

interface CustomerRouteState {
  customer?: ApiCustomer;
}

function readCachedCustomer(id: string | undefined) {
  if (!id) return null;
  const value = sessionStorage.getItem(`dvi_customer_${id}`);
  if (!value) return null;

  try {
    return JSON.parse(value) as ApiCustomer;
  } catch {
    return null;
  }
}

export function CustomerDetailPage() {
  const { id } = useParams();
  const { accessToken } = useAuth();
  const location = useLocation();
  const routeCustomer = (location.state as CustomerRouteState | null)?.customer;

  const [customer, setCustomer] = useState<ApiCustomer | null>(() => routeCustomer ?? readCachedCustomer(id));
  const [loading, setLoading] = useState(!customer);
  const [loadError, setLoadError] = useState<string | null>(null);
  // GET /admin/customers/{id}'s own times; the list row's (possibly cached) ones until it loads,
  // and on an older backend that doesn't send them.
  const [times, setTimes] = useState<{ id: string; created_at?: string; last_activity_at?: string | null } | null>(null);
  const onCustomerLoaded = useCallback((detail: ApiCustomerDetail) => {
    setTimes({ id: detail.id, created_at: detail.created_at, last_activity_at: detail.last_activity_at });
  }, []);
  const ownTimes = times && times.id === customer?.id ? times : null;
  const createdAt = ownTimes?.created_at ?? customer?.created_at;
  const lastActivityAt = ownTimes?.last_activity_at !== undefined ? ownTimes.last_activity_at : customer?.last_activity_at;

  useEffect(() => {
    if (!id || !accessToken || customer?.id === id) return;

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    listCustomers(accessToken, { page: 1, page_size: 100, search: id })
      .then((res) => {
        if (cancelled) return;
        const match = res.items.find((item) => item.id === id) ?? null;
        setCustomer(match);
        if (match) {
          sessionStorage.setItem(`dvi_customer_${match.id}`, JSON.stringify(match));
        } else {
          setLoadError("Customer details are not available. Please open the record from the customers list.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof ApiError ? err.message : "Failed to load customer details.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, customer?.id, id]);

  return (
    <div>
      <BackLink to="/admin/customers" label="Back to customers" />

      {loading && (
        <Card className="p-10 text-center text-sm text-text-muted">Loading customer profile...</Card>
      )}

      {!loading && loadError && (
        <Card className="p-10 text-center text-sm text-text-muted">{loadError}</Card>
      )}

      {!loading && customer && (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Avatar name={customer.full_name || "Unnamed lead"} className="h-14 w-14 text-base" />
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold text-text">{customer.full_name || "Unnamed lead"}</h1>
                  <StatusBadge status={customer.status} />
                </div>
                <p className="text-sm text-text-muted">{customer.id}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card className="p-5">
                <h3 className="mb-4 text-sm font-bold text-text">Customer Profile</h3>
                <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-text-muted">Full name</dt>
                    <dd className="font-medium text-text">{customer.full_name || "-"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">Customer ID</dt>
                    <dd className="font-medium text-text">{customer.id}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">Email</dt>
                    <dd className="font-medium text-text">{customer.email ?? "-"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">Phone</dt>
                    <dd className="font-medium text-text">{customer.phone ?? "-"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">Created</dt>
                    <dd className="font-medium text-text">{formatDateTime(createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">Last activity</dt>
                    <dd className="font-medium text-text">{formatDateTime(lastActivityAt)}</dd>
                  </div>
                </dl>
              </Card>

              {accessToken && (
                <CustomerPaymentPlans
                  key={customer.id}
                  accessToken={accessToken}
                  customerId={customer.id}
                  onCustomerLoaded={onCustomerLoaded}
                />
              )}
            </div>

            <div className="min-w-0 space-y-6">
              <Card className="p-5">
                <h3 className="mb-4 text-sm font-bold text-text">Status</h3>
                <dl className="space-y-3 text-sm">
                  <div>
                    <dt className="text-xs text-text-muted">Source</dt>
                    <dd>
                      <StatusBadge
                        status={customer.source}
                        label={customerSourceLabel(customer.source)}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-muted">Current status</dt>
                    <dd>
                      <StatusBadge status={customer.status} />
                    </dd>
                  </div>
                </dl>
              </Card>

              {accessToken && (
                <CustomerActivity
                  key={customer.id}
                  accessToken={accessToken}
                  customerId={customer.id}
                  createdAt={createdAt}
                  lastActivityAt={lastActivityAt}
                />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
