const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  "https://divinevisioninfrabackend-301k.onrender.com"
).replace(/\/api\/v1\/?$/, "").replace(/\/+$/, "");

export interface FastApiValidationError {
  type: string;
  loc: (string | number)[];
  msg: string;
  input?: unknown;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  retryAfter: string | null;
  /** Raw `detail` from a FastAPI 422 validation body, when the error is shaped that way. */
  validationErrors?: FastApiValidationError[];
  requestId: string | null;
  /** The response's raw `detail`, for errors that carry more than a code and message. */
  detail?: unknown;

  constructor(
    status: number,
    message: string,
    code?: string,
    validationErrors?: FastApiValidationError[],
    retryAfter: string | null = null,
    requestId: string | null = null
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.validationErrors = validationErrors;
    this.retryAfter = retryAfter;
    this.requestId = requestId;
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : null;
  const textBody = !isJson && !res.ok ? await res.text().catch(() => "") : "";

  if (!res.ok) {
    const detail = body?.detail;

    if (Array.isArray(detail)) {
      const message =
        detail
          .map((d: FastApiValidationError) => {
            const field = Array.isArray(d.loc) ? d.loc.filter((p) => p !== "body").join(".") : null;
            return field ? `${field}: ${d.msg}` : d.msg;
          })
          .filter(Boolean)
          .join(" ") || `Request failed with status ${res.status}`;
      throw new ApiError(
        res.status,
        message,
        detail[0]?.type,
        detail,
        res.headers.get("Retry-After"),
        res.headers.get("X-Request-ID")
      );
    }

    const code = typeof detail === "string" ? detail : detail?.code;
    const message =
      (typeof detail === "string" ? detail : detail?.message) ??
      body?.message ??
      (textBody.trim() || `Request failed with status ${res.status}`);
    const error = new ApiError(
      res.status,
      message,
      code,
      undefined,
      res.headers.get("Retry-After"),
      res.headers.get("X-Request-ID")
    );
    error.detail = detail;
    throw error;
  }

  return body as T;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  return parseResponse<T>(res);
}

export interface AdminUser {
  id: string;
  full_name: string;
  employee_id: string;
  email: string;
  [key: string]: unknown;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

export interface RefreshResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export function signup(payload: {
  full_name: string;
  employee_id: string;
  email: string;
  password: string;
}): Promise<AdminUser> {
  return request<AdminUser>("/admin/signup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function verifySignup(payload: { email: string; otp: string }): Promise<{ message: string }> {
  return request<{ message: string }>("/admin/verify-signup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function resendSignupOtp(email: string): Promise<{ message: string }> {
  return request<{ message: string }>("/admin/resend-signup-otp", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function login(payload: { email: string; password: string }): Promise<TokenResponse> {
  return request<TokenResponse>("/admin/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function refresh(refreshToken: string): Promise<RefreshResponse> {
  return handleUnauthorized(request<RefreshResponse>("/admin/refresh", {
    method: "POST",
    body: JSON.stringify({ refresh_token: refreshToken }),
  }));
}

export function forgotPassword(email: string): Promise<{ message: string }> {
  return request<{ message: string }>("/admin/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function resetPassword(payload: {
  email: string;
  otp: string;
  new_password: string;
}): Promise<{ message: string }> {
  return request<{ message: string }>("/admin/reset-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** Registered once by AuthProvider so a 401 on any authenticated request can trigger logout + redirect. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler;
}

function handleUnauthorized<T>(promise: Promise<T>): Promise<T> {
  return promise.catch((err) => {
    if (err instanceof ApiError && err.status === 401) {
      unauthorizedHandler?.();
      // Session is being torn down and the app is about to redirect to
      // /admin/login — never resolve so callers don't briefly render a
      // stale error state before the redirect unmounts them.
      return new Promise<T>(() => {});
    }
    throw err;
  });
}

export function authRequest<T>(
  path: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<T> {
  return handleUnauthorized(
    request<T>(path, {
      ...options,
      headers: {
        ...options.headers,
        Authorization: `Bearer ${accessToken}`,
      },
    })
  );
}

/** Like authRequest, but for multipart/form-data bodies — never sets a JSON Content-Type. */
export function authUploadRequest<T>(
  path: string,
  accessToken: string,
  formData: FormData,
  headers: HeadersInit = {}
): Promise<T> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("Authorization", `Bearer ${accessToken}`);
  requestHeaders.set("Accept", "application/json");
  return handleUnauthorized(
    fetch(`${API_BASE_URL}${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: formData,
    }).then((res) => parseResponse<T>(res))
  );
}

export interface ApiAdminProfile {
  id: string;
  full_name: string;
  employee_id: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  initials: string;
  is_super_admin: boolean;
  approval_status: "pending" | "approved" | "rejected";
  created_by: string | null;
  created_date: string | null;
  last_updated_by: string | null;
  last_updated_date: string | null;
}

export type AdminApprovalStatus = "pending" | "approved" | "rejected";
export interface ApiAdminApproval {
  id: string;
  full_name: string;
  employee_id: string;
  email: string;
  approval_status: AdminApprovalStatus;
  approval_decided_by: string | null;
  approval_decided_date: string | null;
  approval_note: string | null;
  created_date: string;
}

export function listAdminApprovals(accessToken: string, status: AdminApprovalStatus) {
  return authRequest<{ items: ApiAdminApproval[] }>(`/admin/approvals?status=${status}`, accessToken);
}

export function decideAdminApproval(
  accessToken: string,
  id: string,
  decision: "approve" | "reject",
  note?: string
) {
  return authRequest<ApiAdminApproval>(`/admin/approvals/${encodeURIComponent(id)}/${decision}`, accessToken, {
    method: "POST",
    body: JSON.stringify(note ? { note } : {}),
  });
}

export function getAdminProfile(accessToken: string): Promise<ApiAdminProfile> {
  return authRequest<ApiAdminProfile>("/admin/profile", accessToken);
}

export function uploadAdminProfilePhoto(accessToken: string, file: File): Promise<ApiAdminProfile> {
  const formData = new FormData();
  formData.append("file", file);
  return authUploadRequest<ApiAdminProfile>("/admin/profile/photo", accessToken, formData);
}

export interface SupportTicketPayload {
  subject: string;
  description: string;
}

export interface ApiSupportTicket {
  ticket_number: string;
  subject: string;
  description: string;
  raised_by: string | null;
  submitted_date: string;
  email_sent: boolean;
}

export function submitSupportTicket(
  accessToken: string,
  payload: SupportTicketPayload
): Promise<ApiSupportTicket> {
  return authRequest<ApiSupportTicket>("/admin/support-tickets", accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** OFFLINE_IMPORT: a buyer loaded from the client's sheets (bought offline). */
export type CustomerSource = "WEBSITE" | "BROKER_CHANNEL" | "OFFLINE_IMPORT";
export type CustomerStatus = "LEAD" | "ACTIVE" | "BOOKED" | "INACTIVE";

export interface ApiCustomer {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  source: CustomerSource;
  status: CustomerStatus;
  created_at: string;
  last_activity_at: string;
  /** Short codes of the payment plans on the customer's plots ("PP1"); absent on older backends. */
  payment_plans?: string[];
  /** Every plot the customer holds, with its own plan (null = none linked yet); absent on older backends. */
  plot_plans?: ApiCustomerPlotPlanRef[];
}

export interface ApiCustomerPlotPlanRef {
  project_name: string | null;
  unit_number: string | null;
  /** Short code, e.g. "PP1". */
  payment_plan: string | null;
  /** The plot's own applicant; can differ from the account holder when buyers share an email. */
  applicant_name?: string | null;
}

export interface CustomerListResponse {
  items: ApiCustomer[];
  pagination: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
}

export interface CustomerListParams {
  page?: number;
  page_size?: number;
  search?: string;
  source?: CustomerSource;
  status?: CustomerStatus;
  sort?: string;
}

export function listCustomers(
  accessToken: string,
  params: CustomerListParams = {}
): Promise<CustomerListResponse> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<CustomerListResponse>(`/admin/customers${qs ? `?${qs}` : ""}`, accessToken);
}

export function createCustomer(
  accessToken: string,
  payload: { full_name: string; email: string; phone: string }
): Promise<ApiCustomer> {
  return authRequest<ApiCustomer>("/admin/customers", accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * plan_needed: no payment plan linked yet. price_needed: plan + booking date linked, prices
 * missing (no demand letter yet). complete: schedule built from the prices.
 */
export type PlotTermsStatus = "plan_needed" | "price_needed" | "complete";
export type PlotScheduleStatus = "paid" | "due" | "overdue" | "upcoming";

export interface ApiCustomerPlotScheduleRow {
  milestone_no: number | null;
  label: string | null;
  percent: number | null;
  /** YYYY-MM-DD; null until its event (e.g. the offer of possession) has a date. */
  due_date: string | null;
  /** The instalment in full. */
  amount: number;
  /** Paid towards it so far (all of it once paid); absent on older backends. */
  amount_paid?: number;
  /** Still to pay: amount - amount_paid; absent on older backends. */
  balance?: number;
  status: PlotScheduleStatus;
}

/** One plot of a customer: a website booking or an offline buyer's plot. */
export interface ApiCustomerPlot {
  document_id: string;
  /** Its row in the Bookings tab, when it has one. */
  booking_id?: string | null;
  record_type: "offline" | "website";
  project_name: string | null;
  unit_number: string | null;
  /** The plot's own applicant (buyers sharing an email share one account, not their applicants). */
  applicant_name: string | null;
  /** First and second co-applicant, when given. */
  co_applicant_names?: string[];
  payment_plan: { code: string; short_code: string | null; name: string | null; version: number | null } | null;
  /** YYYY-MM-DD */
  booking_date: string | null;
  sale_price: number | null;
  plc: number | null;
  ifms: number | null;
  cam: number | null;
  total: number | null;
  amount_received: number | null;
  outstanding: number | null;
  terms_status: PlotTermsStatus;
  /** Only an offline buyer's plot; a website booking keeps the terms it was paid against. */
  terms_editable: boolean;
  demand_letter_available: boolean;
  /**
   * Whether the customer may download this plot's demand letter from their website account. Set
   * per plot by an admin; off by default. Absent on an older backend.
   */
  demand_letter_on_website?: boolean;
  /** The same for its allotment letter. Absent on an older backend. */
  allotment_letter_on_website?: boolean;
  /**
   * The allotment letter's date (YYYY-MM-DD, IST): the day an admin first showed it on the website,
   * kept when it is hidden again. Null until then; the admin's copy is dated today meanwhile.
   */
  allotment_letter_issued_on?: string | null;
  schedule: ApiCustomerPlotScheduleRow[];
}

export interface ApiCustomerDetail {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  source: "WEBSITE" | "OFFLINE_IMPORT";
  /** When the account was created. Absent on an older backend. */
  created_at?: string;
  /**
   * The customer's own latest successful action (a login, payment, download...). Admin changes,
   * imports and failed logins don't count. Absent on an older backend.
   */
  last_activity_at?: string | null;
  plots: ApiCustomerPlot[];
}

/** A customer with each of their plots and its payment plan. */
export function getCustomerDetail(accessToken: string, customerId: string): Promise<ApiCustomerDetail> {
  return authRequest<ApiCustomerDetail>(`/admin/customers/${encodeURIComponent(customerId)}`, accessToken);
}

/** Who did it. "broker" is reserved: nothing writes it yet. */
export type ActivityActorType = "customer" | "admin" | "broker" | "system";

/** One entry of a customer's activity log. Entries are never edited or deleted. */
export interface ApiCustomerActivity {
  id: string;
  /** e.g. "auth.login". Never hard-code the list: new ones are added without notice. */
  event_type: string;
  /** The part of event_type before the dot, e.g. "auth". */
  category: string;
  outcome: "success" | "failure";
  actor_type: ActivityActorType | (string & {});
  actor_id: string | null;
  /** The admin's name at the time; null for customer and system entries. */
  actor_name: string | null;
  entity_type: string | null;
  entity_id: string | null;
  /** A ready-to-show line. Plain text: it can hold what customers and admins typed. */
  message: string;
  /** Depends on the event; `changes` ({field: {from, to}}) on an admin's edit, `reason` on a failure. */
  details: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  /** Matches the server logs' request id, for support. */
  request_id: string | null;
  /** UTC */
  occurred_at: string;
}

export interface CustomerActivityPage {
  items: ApiCustomerActivity[];
  /** Send back unchanged as `cursor` for the next (older) page; null on the last page. */
  next_cursor: string | null;
}

export interface CustomerActivityParams {
  /** 1-100; the server's default is 50. */
  limit?: number;
  /** The previous page's next_cursor, as is. */
  cursor?: string;
  category?: string;
  event_type?: string;
  actor_type?: ActivityActorType;
  outcome?: "success" | "failure";
  /** YYYY-MM-DD, an IST calendar day, inclusive. */
  from?: string;
  /** YYYY-MM-DD, an IST calendar day, inclusive; at most 366 days after `from`. */
  to?: string;
}

/** A customer's activity, newest first, a page at a time. */
export function listCustomerActivity(
  accessToken: string,
  customerId: string,
  params: CustomerActivityParams = {}
): Promise<CustomerActivityPage> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<CustomerActivityPage>(
    `/admin/customers/${encodeURIComponent(customerId)}/activity${qs ? `?${qs}` : ""}`,
    accessToken
  );
}

export interface PlotPaymentTermsPayload {
  /** A plan code, short code ("PP1") or the client's label ("PL-10-15-25-25-15-10"). */
  payment_plan: string;
  /** YYYY-MM-DD, not in the future. */
  booking_date: string;
  /**
   * The request replaces the plot's terms: a null (or missing) price is removed. Without
   * sale_price only the plan and booking date are kept (the plot waits for prices).
   */
  sale_price?: number | null;
  plc?: number | null;
  ifms?: number | null;
  cam?: number | null;
  /** Total the buyer has paid to date; instalments are marked paid oldest first. */
  amount_received?: number | null;
}

/** Links a plan, booking date and (optionally) prices + amount received to an offline buyer's plot. */
export function setPlotPaymentTerms(
  accessToken: string,
  customerId: string,
  documentId: string,
  payload: PlotPaymentTermsPayload
): Promise<ApiCustomerPlot> {
  return authRequest<ApiCustomerPlot>(
    `/admin/customers/${encodeURIComponent(customerId)}/plots/${encodeURIComponent(documentId)}/payment-terms`,
    accessToken,
    { method: "PUT", body: JSON.stringify(payload) }
  );
}

/**
 * Shows (true) or hides (false) one plot's demand letter on the customer's website account. The
 * customer's other plots keep their own setting. 404 plot_not_found when it isn't this customer's.
 */
export function setPlotDemandLetterOnWebsite(
  accessToken: string,
  customerId: string,
  documentId: string,
  onWebsite: boolean
): Promise<ApiCustomerPlot> {
  return authRequest<ApiCustomerPlot>(
    `/admin/customers/${encodeURIComponent(customerId)}/plots/${encodeURIComponent(documentId)}/demand-letter-on-website`,
    accessToken,
    { method: "PUT", body: JSON.stringify({ on_website: onWebsite }) }
  );
}

/** The plot's Demand Letter (the same PDF the customer gets). 409 payment_details_pending until priced. */
export function downloadPlotDemandLetter(accessToken: string, customerId: string, documentId: string) {
  return authDownloadRequest(
    `/admin/customers/${encodeURIComponent(customerId)}/plots/${encodeURIComponent(documentId)}/demand-letter`,
    accessToken
  );
}

/**
 * Shows (true) or hides (false) one plot's allotment letter on the customer's website account. The
 * first time it is shown dates the letter. 404 plot_not_found when it isn't this customer's;
 * 409 booking_not_active to show it for a rejected or cancelled booking.
 */
export function setPlotAllotmentLetterOnWebsite(
  accessToken: string,
  customerId: string,
  documentId: string,
  onWebsite: boolean
): Promise<ApiCustomerPlot> {
  return authRequest<ApiCustomerPlot>(
    `/admin/customers/${encodeURIComponent(customerId)}/plots/${encodeURIComponent(documentId)}/allotment-letter-on-website`,
    accessToken,
    { method: "PUT", body: JSON.stringify({ on_website: onWebsite }) }
  );
}

/** The plot's Allotment Letter (the same PDF the customer gets), shown on the website or not. */
export function downloadPlotAllotmentLetter(accessToken: string, customerId: string, documentId: string) {
  return authDownloadRequest(
    `/admin/customers/${encodeURIComponent(customerId)}/plots/${encodeURIComponent(documentId)}/allotment-letter`,
    accessToken
  );
}

export type BrokerProject = "suraksha-enclave" | "ops-divine-greens";
export type BrokerSort = "-created_at" | "created_at" | "full_name" | "-full_name";

export interface ApiBroker {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  project: BrokerProject;
  created_at: string;
  last_activity_at: string;
}

export interface BrokerListResponse {
  items: ApiBroker[];
  pagination: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
}

export interface BrokerListParams {
  page?: number;
  page_size?: number;
  search?: string;
  project?: BrokerProject;
  sort?: BrokerSort;
}

export function listBrokers(
  accessToken: string,
  params: BrokerListParams = {}
): Promise<BrokerListResponse> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<BrokerListResponse>(`/admin/brokers${qs ? `?${qs}` : ""}`, accessToken);
}

export type VisitOriginType = "CUSTOMER" | "CHANNEL_PARTNER";
export type VisitStatus =
  | "requested"
  | "scheduled"
  | "confirmed"
  | "completed"
  | "follow_up"
  | "no_show"
  | "converted"
  | "cancelled";
export type VisitSort = "visit_date" | "-visit_date" | "created_at" | "-created_at" | "customer_name" | "-customer_name";

export interface ApiVisit {
  id: string;
  origin_type: VisitOriginType;
  customer_name: string;
  customer_contact: string | null;
  project_name: BrokerProject | null;
  plot_number: string | null;
  source: string | null;
  assigned_to: string | null;
  customer_email: string | null;
  preferred_window: string | null;
  visit_date: string | null;
  visit_time: string | null;
  status: VisitStatus;
  notes: string | null;
  created_at: string;
  last_activity_at: string;
}

export interface VisitListResponse {
  items: ApiVisit[];
  pagination: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
}

export interface VisitListParams {
  page?: number;
  page_size?: number;
  search?: string;
  origin_type?: VisitOriginType;
  status?: VisitStatus;
  sort?: VisitSort;
}

export function listVisits(
  accessToken: string,
  params: VisitListParams = {}
): Promise<VisitListResponse> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<VisitListResponse>(`/admin/visits${qs ? `?${qs}` : ""}`, accessToken);
}

export function getVisit(accessToken: string, id: string): Promise<ApiVisit> {
  return authRequest<ApiVisit>(`/admin/visits/${id}`, accessToken);
}

export type BookingStatus = "pending_kyc_review" | "booked" | "rejected" | "cancelled";
export type KycStatus = "pending" | "verified" | "needs_resubmission" | "rejected";
export type BookingDocumentType =
  | "aadhaar_front"
  | "aadhaar_back"
  | "pan_card"
  | "applicant_photo"
  | "cancelled_cheque";

export function uploadBookingDocument(
  accessToken: string,
  bookingId: string,
  documentType: BookingDocumentType,
  file: File,
  expectedVersion: number,
  note: string,
  idempotencyKey: string
): Promise<ApiBookingDetail> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("expected_version", String(expectedVersion));
  if (note.trim()) formData.append("note", note.trim());

  return authUploadRequest<ApiBookingDetail>(
    `/admin/bookings/${encodeURIComponent(bookingId)}/documents/${encodeURIComponent(documentType)}`,
    accessToken,
    formData,
    { "Idempotency-Key": idempotencyKey }
  );
}

export interface ApiBookingListItem {
  id: string;
  customer_id: string;
  customer_name: string;
  /** The plot's own applicant (buyers sharing an email share one account). */
  applicant_name?: string | null;
  project_name: string;
  unit_number: string;
  amount: number;
  /** A plot sold offline and migrated from the client's sheet. */
  is_offline?: boolean;
  /** Of a booked plot's payment plan; null until its schedule exists, absent on older backends. */
  total?: number | null;
  amount_received?: number | null;
  outstanding?: number | null;
  next_payment?: ApiBookingNextPayment | null;
  status: BookingStatus;
  kyc_status: KycStatus;
  version: number;
  created_at: string;
  last_activity_at: string;
}

/** The instalment a booking's customer pays next: what is left of the first one not fully paid. */
export interface ApiBookingNextPayment {
  label: string | null;
  amount: number;
  /** Null until its event (e.g. the offer of possession) has a date. */
  due_date: string | null;
  due_text: string | null;
  /** Negative when overdue. */
  days_until_due: number | null;
  status: "overdue" | "due" | "upcoming";
}

export interface BookingListResponse {
  items: ApiBookingListItem[];
  pagination: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
}

export interface BookingListParams {
  page?: number;
  page_size?: number;
  /** Exact customer filter. Ignored by backends that don't support it yet, so callers must still filter. */
  customer_id?: string;
  search?: string;
  status?: BookingStatus;
  kyc_status?: KycStatus;
}

export function listBookings(
  accessToken: string,
  params: BookingListParams = {}
): Promise<BookingListResponse> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<BookingListResponse>(`/admin/bookings${qs ? `?${qs}` : ""}`, accessToken);
}

export interface ApiBookingDocument {
  document_type: BookingDocumentType;
  label: string;
  uploaded: boolean;
  preview_url: string | null;
  preview_url_expires_in: number | null;
  uploaded_at: string | null;
}

export interface ApiBookingDecision {
  actor: string;
  action: string;
  note: string | null;
  created_at: string;
}

export interface ApiBookingDetail {
  id: string;
  status: BookingStatus;
  kyc_status: KycStatus;
  version: number;
  admin_note: string | null;
  /** A plot sold offline and migrated from the client's sheet: can't be cancelled / refunded here. */
  is_offline?: boolean;
  /** Whether the KYC checklist accepts an upload right now. Absent on older backends. */
  can_upload_documents?: boolean;
  /**
   * Whether verifyBookingKyc would be accepted right now: an offline booking with all its
   * documents uploaded and able to be opened (preview_url), not verified yet. Absent on
   * backends without that endpoint.
   */
  can_verify_kyc?: boolean;
  /** The plot's own applicant (buyers sharing an email share one account). */
  applicant_name?: string | null;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  project_name: string;
  unit_number: string;
  amount: number;
  payment_id: string;
  payment_method: string;
  payment_status: string;
  /** Gateway payment id, with the Razorpay field retained for older backend instances. */
  gateway_payment_id?: string | null;
  razorpay_payment_id?: string | null;
  utr_number: string | null;
  cheque_number: string | null;
  documents: ApiBookingDocument[];
  decision_history: ApiBookingDecision[];
  /** Empty until a Booking Application document is uploaded for this booking. */
  payment_schedule: ApiPaymentMilestone[];
  next_due: ApiNextDue | null;
  amount_received: number | null;
  /** The plan and prices the customer booked with. Null for legacy bookings / before the application upload. */
  payment_plan?: ApiBookingPlanSnapshot | null;
  created_at: string;
  last_activity_at: string;
}

/** Snapshot of the chosen payment plan, stored on the booking application when it was created. */
export interface ApiBookingPlanSnapshot {
  code?: string | null;
  short_code?: string | null;
  name?: string | null;
  version?: number | null;
  sale_price?: number | null;
  plc?: number | null;
  ifms?: number | null;
  cam?: number | null;
  total?: number | null;
  booking_amount?: number | null;
}

/** pending_review: a payment was submitted for this installment and awaits confirmation. */
export type InstallmentStatus = "paid" | "pending_review" | "overdue" | "due" | "upcoming";

export interface ApiPaymentMilestone {
  id: string;
  label: string;
  percent: number;
  due_days: number;
  /** Null when the instalment is counted from an event with no date yet (possession / custom). */
  due_date: string | null;
  /** e.g. "30 days after Completion of plinth" — shown when there is no due_date. */
  due_text?: string | null;
  /** What is payable now: the instalment, or what is left of it when paid in parts. */
  amount: number;
  /** The instalment in full, and what is paid towards it; absent on older backends. */
  instalment_amount?: number | null;
  amount_paid?: number | null;
  status: InstallmentStatus;
  /** The backend rejects a payment for this milestone before this date. */
  pay_enabled_from: string;
  paid_on: string | null;
  paid_payment_id: string | null;
}

export interface ApiNextDue {
  milestone_id: string;
  label: string;
  amount: number;
  /** Null when nothing dated is left: the next instalment waits on an event (possession / custom). */
  due_date: string | null;
  /** Negative when overdue. */
  days_until_due: number | null;
  status: InstallmentStatus;
  last_reminder_kind: string | null;
  last_reminder_at: string | null;
}

export function getBooking(accessToken: string, id: string): Promise<ApiBookingDetail> {
  return authRequest<ApiBookingDetail>(`/admin/bookings/${id}`, accessToken);
}

export interface BookingDecisionPayload {
  note?: string;
  version: number;
}

export function approveBooking(
  accessToken: string,
  id: string,
  payload: BookingDecisionPayload
): Promise<ApiBookingDetail> {
  return authRequest<ApiBookingDetail>(`/admin/bookings/${id}/approve`, accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Marks an existing (offline) customer's KYC as verified. Changes nothing else and sends no
 * email. Replacing a document afterwards puts it back to pending, so the KYC status is always
 * the one in the latest response. 503 kyc_documents_unavailable: nothing changed, try again.
 * 503 kyc_verified_refresh_failed: it IS verified; reload the booking, never send it again.
 */
export function verifyBookingKyc(
  accessToken: string,
  id: string,
  payload: BookingDecisionPayload
): Promise<ApiBookingDetail> {
  return authRequest<ApiBookingDetail>(`/admin/bookings/${encodeURIComponent(id)}/verify-kyc`, accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function rejectBooking(
  accessToken: string,
  id: string,
  payload: BookingDecisionPayload
): Promise<ApiBookingDetail> {
  return authRequest<ApiBookingDetail>(`/admin/bookings/${id}/reject`, accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Cancels a booking at either the KYC-review stage or once the plot is already
// booked, releasing the plot back to available and starting a refund.
export function cancelBookedPlot(
  accessToken: string,
  id: string,
  payload: BookingDecisionPayload
): Promise<ApiBookingDetail> {
  return authRequest<ApiBookingDetail>(`/admin/bookings/${id}/cancel`, accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type InstallmentPaymentMethod = "cash" | "cheque" | "rtgs_neft";

export interface RecordInstallmentPaymentPayload {
  amount: number;
  method: InstallmentPaymentMethod;
  utr_number?: string;
  cheque_number?: string;
  note?: string;
}

// Records an installment collected outside the gateway. Milestones must be paid
// in order and not before their pay_enabled_from date; returns the refreshed booking.
export function recordInstallmentPayment(
  accessToken: string,
  bookingId: string,
  milestoneId: string,
  payload: RecordInstallmentPaymentPayload
): Promise<ApiBookingDetail> {
  return authRequest<ApiBookingDetail>(
    `/admin/bookings/${bookingId}/installments/${milestoneId}/payments`,
    accessToken,
    { method: "POST", body: JSON.stringify(payload) }
  );
}

/**
 * Reads the filename from a Content-Disposition header, preferring the RFC 5987
 * `filename*=charset'lang'value` form. Never throws — a malformed value just yields null.
 */
function parseContentDispositionFilename(disposition: string | null): string | null {
  if (!disposition) return null;

  const extended = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(disposition);
  if (extended) {
    try {
      return decodeURIComponent(extended[2].trim().replace(/^"|"$/g, "")) || null;
    } catch {
      // Fall through to the plain filename param.
    }
  }

  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(disposition);
  const value = (plain?.[1] ?? plain?.[2])?.trim();
  return value || null;
}

/**
 * Authenticated GET of a binary file (e.g. a PDF). The filename is only readable
 * cross-origin if the backend sends `Access-Control-Expose-Headers: Content-Disposition`;
 * otherwise it is null and callers fall back to their own name.
 */
export function authDownloadRequest(
  path: string,
  accessToken: string,
  signal?: AbortSignal
): Promise<{ blob: Blob; filename: string | null }> {
  return handleUnauthorized(
    fetch(`${API_BASE_URL}${path}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    }).then(async (res) => {
      if (!res.ok) return parseResponse<never>(res);
      const filename = parseContentDispositionFilename(res.headers.get("content-disposition"));
      return { blob: await res.blob(), filename };
    })
  );
}

/** The customer's own uploaded, signed booking application form — any booking status. */
export function downloadApplicationForm(accessToken: string, bookingId: string) {
  return authDownloadRequest(`/admin/bookings/${encodeURIComponent(bookingId)}/application-form`, accessToken);
}

/**
 * The booking's Allotment Letter: the same letter the customer gets and the Customers page offers
 * (dated the day it was first shown on the website, with the plot's payment plan). Booked plots only
 * (409 booking_not_booked otherwise).
 */
export function downloadAllotmentLetter(accessToken: string, bookingId: string) {
  return authDownloadRequest(`/admin/bookings/${encodeURIComponent(bookingId)}/allotment-letter`, accessToken);
}

/** Generated Demand Letter from the live payment schedule — booked plots only. */
export function downloadDemandLetter(accessToken: string, bookingId: string) {
  return authDownloadRequest(`/admin/bookings/${encodeURIComponent(bookingId)}/demand-letter`, accessToken);
}

export type RevenueStatus = "captured" | "cash_recorded" | "refund_pending" | "refunded";
/** offline: received before go-live, migrated as one total. */
export type RevenueMethod = "razorpay" | "zoho" | "cash" | "rtgs_neft" | "cheque" | "offline";

export interface RevenueSummaryParams {
  date_from?: string;
  date_to?: string;
}

export interface ApiRevenueSummary {
  total_transactions: number;
  gross_amount: number;
  net_amount: number;
  captured_amount: number;
  cash_amount: number;
  refund_pending_amount: number;
  refunded_amount: number;
}

export function getRevenueSummary(
  accessToken: string,
  params: RevenueSummaryParams = {}
): Promise<ApiRevenueSummary> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<ApiRevenueSummary>(`/admin/revenue/summary${qs ? `?${qs}` : ""}`, accessToken);
}

export interface ApiRevenueTransaction {
  transaction_id: string;
  booking_id: string | null;
  customer_id: string;
  customer_name: string | null;
  project_name: string | null;
  unit_number: string | null;
  amount: number;
  currency: string;
  method: RevenueMethod;
  status: RevenueStatus;
  created_at: string;
}

export interface ApiRevenueTransactionDetail extends ApiRevenueTransaction {
  gateway_payment_id?: string | null;
  razorpay_payment_id?: string | null;
  utr_number: string | null;
}

export interface RevenueTransactionListResponse {
  items: ApiRevenueTransaction[];
  pagination: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
}

export interface RevenueTransactionListParams {
  page?: number;
  page_size?: number;
  search?: string;
  status?: RevenueStatus;
  method?: RevenueMethod;
  date_from?: string;
  date_to?: string;
}

export function listRevenueTransactions(
  accessToken: string,
  params: RevenueTransactionListParams = {}
): Promise<RevenueTransactionListResponse> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<RevenueTransactionListResponse>(
    `/admin/revenue/transactions${qs ? `?${qs}` : ""}`,
    accessToken
  );
}

export function getRevenueTransaction(
  accessToken: string,
  id: string
): Promise<ApiRevenueTransactionDetail> {
  return authRequest<ApiRevenueTransactionDetail>(`/admin/revenue/transactions/${id}`, accessToken);
}

export type RefundMethod = "razorpay" | "zoho" | "cash" | "rtgs_neft" | "cheque";
export type RefundStatus =
  | "processing"
  | "completed"
  | "failed"
  | "cash_refund_pending"
  | "cash_collected"
  | "bank_transfer_pending"
  | "bank_transfer_completed";

export interface ApiRefundListItem {
  id: string;
  booking_id: string | null;
  customer_id: string;
  customer_name: string | null;
  project_name: string | null;
  unit_number: string | null;
  amount: number;
  currency: string;
  method: RefundMethod;
  status: RefundStatus;
  refund_initiated_date: string | null;
  refund_completed_date: string | null;
}

export interface ApiRefundDetail extends ApiRefundListItem {
  gateway_payment_id?: string | null;
  razorpay_payment_id?: string | null;
  gateway_refund_id?: string | null;
  razorpay_refund_id?: string | null;
  utr_number: string | null;
  refund_note: string | null;
  created_at: string;
}

export interface RefundListResponse {
  items: ApiRefundListItem[];
  pagination: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
}

export interface RefundListParams {
  page?: number;
  page_size?: number;
  search?: string;
  status?: RefundStatus;
  method?: RefundMethod;
}

export function listRefunds(
  accessToken: string,
  params: RefundListParams = {}
): Promise<RefundListResponse> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<RefundListResponse>(`/admin/refunds${qs ? `?${qs}` : ""}`, accessToken);
}

export function getRefund(accessToken: string, paymentId: string): Promise<ApiRefundDetail> {
  return authRequest<ApiRefundDetail>(`/admin/refunds/${paymentId}`, accessToken);
}

export function retryRefund(accessToken: string, paymentId: string): Promise<ApiRefundDetail> {
  return authRequest<ApiRefundDetail>(`/admin/refunds/${paymentId}/retry`, accessToken, {
    method: "POST",
  });
}

export function markRefundCollected(
  accessToken: string,
  paymentId: string,
  note?: string
): Promise<ApiRefundDetail> {
  return authRequest<ApiRefundDetail>(`/admin/refunds/${paymentId}/mark-collected`, accessToken, {
    method: "POST",
    body: JSON.stringify({ note: note || undefined }),
  });
}

// ---------------------------------------------------------------------------
// Payment plans (admin). Plan codes contain '/', so they travel in the body.
// ---------------------------------------------------------------------------

/**
 * What an instalment's due date is counted from. "custom" is any other event the admin
 * types (e.g. "Completion of plinth"): it is shown as wording only, with no automatic
 * due date. "custom" needs the backend update described in docs/payment-plan-free-text-due-backend.md.
 */
export type PlanDueTrigger = "booking" | "possession" | "custom";
/** Pairs ("PLC+IFMS" etc.) need the backend update in docs/payment-plan-free-text-due-backend.md. */
export type PlanChargeHead = "PLC" | "IFMS" | "CAM" | "PLC+IFMS" | "PLC+CAM" | "IFMS+CAM" | "ALL";

export interface ApiPlanInstalment {
  seq: number;
  label: string;
  percent: number;
  due_trigger: PlanDueTrigger;
  due_days: number | null;
  /** The admin's own "Counted from" wording, set only when due_trigger is "custom". */
  due_from?: string | null;
  due_text: string;
  charge_head: PlanChargeHead | string | null;
}

export interface ApiPlanExampleRow {
  seq: number;
  label: string;
  percent: number;
  due_text: string;
  basic_amount: number;
  charge_head: string | null;
  charge_amount: number;
  amount: number;
}

export interface ApiPlanExample {
  sale_price: number;
  plc: number;
  ifms: number;
  cam: number;
  total: number;
  booking_amount: number;
  rows: ApiPlanExampleRow[];
}

export interface ApiPaymentPlan {
  code: string;
  short_code: string | null;
  name: string | null;
  description: string | null;
  project_id: string | null;
  version: number;
  /** Missing when the stored plan fails validation (valid = false). */
  instalments?: ApiPlanInstalment[];
  booking_percent?: number;
  example?: ApiPlanExample;
  is_active?: boolean;
  sort_order?: number;
  valid?: boolean;
  /**
   * Admin list only: plots with an active booking (pending KYC review or booked) made on
   * this exact plan version. Missing until the backend update in
   * docs/payment-plan-plots-count-backend.md is live.
   */
  plots_count?: number;
  created_date?: string | null;
  last_updated_date?: string | null;
}

export interface PlanInstalmentInput {
  label: string;
  percent: number;
  due_trigger: PlanDueTrigger;
  due_days: number;
  /** Required when due_trigger is "custom"; omitted otherwise. */
  due_from?: string;
  charge_head: PlanChargeHead | null;
}

export interface PaymentPlanCreatePayload {
  code: string;
  short_code: string;
  name: string;
  description?: string | null;
  project_id?: string | null;
  /** Optional: the backend defaults it to 0. Admins no longer set it; new plans go last. */
  sort_order?: number;
  instalments: PlanInstalmentInput[];
}

/** A new version of an existing plan. Fields left out are copied from its newest version. */
export interface PaymentPlanVersionPayload {
  code: string;
  short_code: string;
  name: string;
  /** "" clears it (null or left out would keep the old text). */
  description: string;
  /** "" = all projects (null or left out would keep the old project). */
  project_id: string;
  sort_order?: number;
  instalments: PlanInstalmentInput[];
}

/** Text of a plan's current version. Only the fields sent change; "" clears the description. */
export interface PaymentPlanDetailsPayload {
  code: string;
  name?: string;
  description?: string;
}

/** Every plan version, active and retired (newest version first per code). */
export function listAdminPaymentPlans(
  accessToken: string,
  projectId?: string
): Promise<{ count: number; plans: ApiPaymentPlan[] }> {
  const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
  return authRequest(`/admin/payment-plans${query}`, accessToken);
}

/** Dry run: checks the plan and returns it with the worked example. Saves nothing. */
export function validatePaymentPlan(accessToken: string, payload: PaymentPlanCreatePayload): Promise<ApiPaymentPlan> {
  return authRequest<ApiPaymentPlan>("/admin/payment-plans/validate", accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/**
 * Switches a plan on or off (its active version, else its newest). Off hides it from new
 * bookings only: customers who already booked on it keep their exact plan version, schedule
 * and demand letters. Returns the updated plan.
 */
export function setPaymentPlanActive(accessToken: string, code: string, isActive: boolean): Promise<ApiPaymentPlan> {
  return authRequest<ApiPaymentPlan>("/admin/payment-plans", accessToken, {
    method: "PATCH",
    body: JSON.stringify({ code, is_active: isActive }),
  });
}

/** Changes the text of a plan's current version (the active one, else the newest). */
export function updatePaymentPlanDetails(
  accessToken: string,
  payload: PaymentPlanDetailsPayload
): Promise<ApiPaymentPlan> {
  return authRequest<ApiPaymentPlan>("/admin/payment-plans", accessToken, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

/**
 * Saves a changed plan as its next version and makes that version active, retiring the
 * others. Customers who already booked keep the version they paid against.
 */
export function createPaymentPlanVersion(
  accessToken: string,
  payload: PaymentPlanVersionPayload
): Promise<ApiPaymentPlan> {
  return authRequest<ApiPaymentPlan>("/admin/payment-plans/versions", accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** Adds a new plan (version 1, active immediately). */
export function createPaymentPlan(accessToken: string, payload: PaymentPlanCreatePayload): Promise<ApiPaymentPlan> {
  return authRequest<ApiPaymentPlan>("/admin/payment-plans", accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// CSV import (admin). Needs the backend endpoint in docs/csv-import-backend.md.
// ---------------------------------------------------------------------------

export type ImportEntity = "customers" | "brokers" | "visits" | "payment-plans";

export interface ImportResult {
  created: number;
  updated: number;
}

/**
 * Saves every row in one all-or-nothing request: if any row is refused, nothing is saved
 * and the 422 `detail.errors` lists each problem by `row` (the spreadsheet row number).
 */
export function importRows(
  accessToken: string,
  entity: ImportEntity,
  rows: Record<string, unknown>[],
  idempotencyKey: string
): Promise<ImportResult> {
  return authRequest<ImportResult>(`/admin/imports/${entity}`, accessToken, {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ rows }),
  });
}

// ---------------------------------------------------------------------------
// Inventory (admin): plots per project, their status and status history.
// ---------------------------------------------------------------------------

export type InventoryStatus = "available" | "held" | "reserved" | "pending_kyc_review" | "booked" | "sold";
/** The statuses an admin can set by hand; the others come from bookings and channel partners. */
export type InventoryManualStatus = "available" | "held" | "sold";
/** Why a plot's status can't be changed here: it belongs to another flow right now. */
export type InventoryStatusLock = "partner_reservation" | "booking" | "buyer_linked";

export interface ApiInventoryProject {
  project_name: string;
  total: number;
  available: number;
  held: number;
  reserved: number;
  pending_kyc_review: number;
  booked: number;
  sold: number;
}

export interface ApiInventoryUnit {
  id: string;
  project_name: string;
  city: string | null;
  locality: string | null;
  block: string | null;
  unit_number: string;
  unit_type: string | null;
  width_mtr: number | null;
  length_mtr: number | null;
  area_sqmt: number | null;
  area_sqyd: number | null;
  status: InventoryStatus;
  sale_source: string | null;
  status_note: string | null;
  last_changed_at: string | null;
  last_changed_by_name: string | null;
}

export interface ApiInventoryStatusChange {
  id: string;
  /** null on the row recorded when the plot was added. */
  old_status: InventoryStatus | null;
  /** "removed" when a sheet-sync rollback deleted the plot. */
  new_status: InventoryStatus | "removed";
  changed_by_role: "admin" | "broker" | "customer" | "system";
  changed_by_name: string;
  source: string;
  note: string | null;
  changed_at: string;
}

export interface ApiInventoryUnitDetail extends ApiInventoryUnit {
  booked_at: string | null;
  status_lock: InventoryStatusLock | null;
  allowed_statuses: InventoryManualStatus[];
  /** Newest first. */
  history: ApiInventoryStatusChange[];
}

export interface InventoryListResponse {
  items: ApiInventoryUnit[];
  pagination: {
    page: number;
    page_size: number;
    total_items: number;
    total_pages: number;
  };
}

export interface InventoryListParams {
  project_name?: string;
  status?: InventoryStatus;
  search?: string;
  page?: number;
  page_size?: number;
}

export function listInventoryProjects(accessToken: string): Promise<{ items: ApiInventoryProject[] }> {
  return authRequest<{ items: ApiInventoryProject[] }>("/admin/inventory/projects", accessToken);
}

export function listInventory(accessToken: string, params: InventoryListParams = {}): Promise<InventoryListResponse> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const qs = query.toString();
  return authRequest<InventoryListResponse>(`/admin/inventory${qs ? `?${qs}` : ""}`, accessToken);
}

export function getInventoryUnit(accessToken: string, id: string): Promise<ApiInventoryUnitDetail> {
  return authRequest<ApiInventoryUnitDetail>(`/admin/inventory/${encodeURIComponent(id)}`, accessToken);
}

/**
 * Changes a plot's status. `expectedStatus` is the status the admin was looking at: if the
 * plot changed since, the server refuses with 409 `status_changed` instead of overwriting it.
 */
export function changeInventoryStatus(
  accessToken: string,
  id: string,
  payload: { status: InventoryManualStatus; expected_status: InventoryStatus; note?: string }
): Promise<ApiInventoryUnitDetail> {
  return authRequest<ApiInventoryUnitDetail>(`/admin/inventory/${encodeURIComponent(id)}/status`, accessToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** One plot of the Inventory export (the Sample CSV's shape). Buyer fields are null for a plot nobody has bought. */
export interface ApiInventoryExportRow extends ApiInventoryUnit {
  company_name: string | null;
  company_address: string | null;
  plot_address: string | null;
  payment_plan: string | null;
  client_name: string | null;
  phone: string | null;
  alternative_number: string | null;
  email: string | null;
  address: string | null;
  co_applicant_email: string | null;
  co_applicant_address: string | null;
  /** YYYY-MM-DD */
  booking_date: string | null;
}

/**
 * The Inventory export as one CSV file built by the server: every plot matching the filters,
 * read in one go (so a plot changing mid-download can't be repeated or skipped). `columns` are
 * the server's column keys; the file keeps its own column order. Cells a spreadsheet would run
 * as a formula already start with an apostrophe, so the file is saved as it comes.
 */
export function downloadInventoryCsv(
  accessToken: string,
  params: Omit<InventoryListParams, "page" | "page_size">,
  columns: string[],
  signal?: AbortSignal
): Promise<{ blob: Blob; filename: string | null }> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  for (const column of columns) query.append("columns", column);
  return authDownloadRequest(`/admin/inventory/export.csv?${query.toString()}`, accessToken, signal);
}
