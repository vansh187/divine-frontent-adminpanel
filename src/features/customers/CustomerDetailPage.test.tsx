import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiCustomer } from "../../lib/api";
import { CustomerDetailPage } from "./CustomerDetailPage";

const listBookings = vi.fn();
const listCustomers = vi.fn();
const getCustomerDetail = vi.fn();
const listCustomerActivity = vi.fn();
vi.mock("../../lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/api")>()),
  listBookings: (...args: unknown[]) => listBookings(...args),
  listCustomers: (...args: unknown[]) => listCustomers(...args),
  getCustomerDetail: (...args: unknown[]) => getCustomerDetail(...args),
  listCustomerActivity: (...args: unknown[]) => listCustomerActivity(...args),
  getBooking: vi.fn(),
}));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ accessToken: "token" }) }));

const customer: ApiCustomer = {
  id: "CUST-1",
  full_name: "Asha Verma",
  email: "asha@example.com",
  phone: "9999999999",
  source: "WEBSITE",
  status: "BOOKED",
  created_at: "2026-11-01T10:00:00Z",
  last_activity_at: "2026-11-02T10:00:00Z",
};

beforeEach(() => {
  listBookings.mockReset();
  listCustomers.mockReset();
  getCustomerDetail.mockReset();
  getCustomerDetail.mockResolvedValue({ plots: [] });
  listCustomerActivity.mockReset();
  listCustomerActivity.mockResolvedValue({ items: [], next_cursor: null });
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/admin/customers/CUST-1", state: { customer } }]}>
      <Routes>
        <Route path="/admin/customers/:id" element={<CustomerDetailPage />} />
      </Routes>
    </MemoryRouter>
  );
}

function activityCard() {
  return screen.getByRole("heading", { name: "Activity" }).parentElement!;
}

describe("CustomerDetailPage", () => {
  it("shows the customer's payment plan section alongside the profile", async () => {
    listBookings.mockResolvedValue({ items: [], pagination: { page: 1, page_size: 100, total_items: 0, total_pages: 0 } });
    render(
      <MemoryRouter initialEntries={[{ pathname: "/admin/customers/CUST-1", state: { customer } }]}>
        <Routes>
          <Route path="/admin/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Customer Profile" })).toBeInTheDocument();
    expect(await screen.findByText(/no active bookings/)).toBeInTheDocument();
    expect(listBookings).toHaveBeenCalledWith("token", expect.objectContaining({ customer_id: "CUST-1" }));
    expect(listCustomers).not.toHaveBeenCalled();
  });

  it("shows the customer's activity, newest first", async () => {
    listBookings.mockResolvedValue({ items: [], pagination: { page: 1, page_size: 100, total_items: 0, total_pages: 0 } });
    listCustomerActivity.mockResolvedValue({
      items: [
        {
          id: "e1", event_type: "auth.login", category: "auth", outcome: "success", actor_type: "customer",
          actor_id: "CUST-1", actor_name: null, entity_type: null, entity_id: null, message: "Logged in",
          details: { channel: "website" }, ip_address: null, user_agent: null, request_id: null,
          occurred_at: "2026-11-28T09:41:12.512000+00:00",
        },
      ],
      next_cursor: null,
    });
    renderPage();

    expect(await within(activityCard()).findByText("Logged in")).toBeInTheDocument();
    expect(listCustomerActivity).toHaveBeenCalledWith("token", "CUST-1", expect.objectContaining({ limit: 20 }));
  });

  it("shows the activity in the side column, right below the status, not under the payment plans", async () => {
    listBookings.mockResolvedValue({ items: [], pagination: { page: 1, page_size: 100, total_items: 0, total_pages: 0 } });
    renderPage();
    await screen.findByText(/no active bookings/);

    const status = screen.getByRole("heading", { name: "Status" }).parentElement!;
    const activity = activityCard();
    const profile = screen.getByRole("heading", { name: "Customer Profile" }).parentElement!;
    expect(activity.parentElement).toBe(status.parentElement);
    expect(status.nextElementSibling).toBe(activity);
    expect(profile.parentElement).not.toBe(activity.parentElement);
  });

  it("takes the customer's created and last-activity times from the customer's own record", async () => {
    listBookings.mockResolvedValue({ items: [], pagination: { page: 1, page_size: 100, total_items: 0, total_pages: 0 } });
    getCustomerDetail.mockResolvedValue({
      id: "CUST-1",
      plots: [],
      created_at: "2026-11-05T15:35:10.000000+00:00",
      last_activity_at: "2026-11-28T09:41:12.512000+00:00",
    });
    renderPage();

    // The list row's times first, then the record's.
    expect(within(activityCard()).getByText("Last activity").nextSibling).toHaveTextContent("2 Nov 2026, 3:30 pm");
    expect(await within(activityCard()).findByText("28 Nov 2026, 3:11 pm")).toBeInTheDocument();
    expect(within(activityCard()).getByText("Customer record created").nextSibling).toHaveTextContent(
      "5 Nov 2026, 9:05 pm"
    );
  });

  it("keeps the list row's times on an older backend that doesn't send them", async () => {
    listBookings.mockResolvedValue({ items: [], pagination: { page: 1, page_size: 100, total_items: 0, total_pages: 0 } });
    getCustomerDetail.mockResolvedValue({ id: "CUST-1", plots: [] });
    renderPage();

    await screen.findByText(/no active bookings/);
    expect(within(activityCard()).getByText("Last activity").nextSibling).toHaveTextContent("2 Nov 2026, 3:30 pm");
    expect(within(activityCard()).getByText("Customer record created").nextSibling).toHaveTextContent(
      "1 Nov 2026, 3:30 pm"
    );
  });
});
