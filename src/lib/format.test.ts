import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, istDateISO, istStamp, parseServerTime } from "./format";

// Run under any TZ (the suite is also run with TZ=UTC and TZ=America/New_York): India time must not move.

describe("istDateISO", () => {
  it("is the calendar day in India, even when UTC (or the admin's own clock) is still on the day before", () => {
    // 19:00 UTC on 13 Nov is 00:30 on 14 Nov in India.
    expect(istDateISO(new Date("2026-11-13T19:00:00Z"))).toBe("2026-11-14");
    expect(istDateISO(new Date("2026-01-05T18:29:00Z"))).toBe("2026-01-05");
    expect(istDateISO(new Date("2026-01-05T18:30:00Z"))).toBe("2026-01-06");
  });
});

describe("istStamp", () => {
  it("is a 24-hour India time", () => {
    expect(istStamp(new Date("2026-11-01T10:30:00Z"))).toBe("2026-11-01 16:00");
    expect(istStamp(new Date("2026-11-01T18:45:00Z"))).toBe("2026-11-02 00:15");
  });
});

describe("parseServerTime", () => {
  it("reads a time without an offset as UTC, the way the backend stores it", () => {
    expect(parseServerTime("2026-11-05T15:35:10").toISOString()).toBe("2026-11-05T15:35:10.000Z");
    expect(parseServerTime("2026-11-05 15:35:10.123456").toISOString()).toBe("2026-11-05T15:35:10.123Z");
    expect(parseServerTime("2026-11-05T15:35").toISOString()).toBe("2026-11-05T15:35:00.000Z");
  });

  it("keeps an offset that is given", () => {
    expect(parseServerTime("2026-11-05T15:35:10.000000+00:00").toISOString()).toBe("2026-11-05T15:35:10.000Z");
    expect(parseServerTime("2026-11-05T21:05:10+05:30").toISOString()).toBe("2026-11-05T15:35:10.000Z");
    expect(parseServerTime("2026-11-05T15:35:10Z").toISOString()).toBe("2026-11-05T15:35:10.000Z");
  });
});

describe("formatDateTime", () => {
  it("shows a server time in India time", () => {
    expect(formatDateTime("2026-11-28T09:41:12.512000+00:00")).toBe("28 Nov 2026, 3:11 pm");
    expect(formatDateTime("2026-11-28T09:41:12Z")).toBe("28 Nov 2026, 3:11 pm");
    // No offset: UTC, so the same moment.
    expect(formatDateTime("2026-11-28T09:41:12")).toBe("28 Nov 2026, 3:11 pm");
    // Late evening UTC is the next morning in India.
    expect(formatDateTime("2026-11-28T20:00:00Z")).toBe("29 Nov 2026, 1:30 am");
  });

  it("leaves nothing or an unreadable value as it is", () => {
    expect(formatDateTime(null)).toBe("-");
    expect(formatDateTime("")).toBe("-");
    expect(formatDateTime("soon")).toBe("soon");
  });
});

describe("formatDate", () => {
  it("shows a date as that calendar day", () => {
    expect(formatDate("2026-11-05")).toBe("5 Nov 2026");
    expect(formatDate("2026-01-01")).toBe("1 Jan 2026");
  });

  it("shows a time's day in India", () => {
    expect(formatDate("2026-11-28T20:00:00Z")).toBe("29 Nov 2026");
    expect(formatDate("2026-11-28T20:00:00")).toBe("29 Nov 2026");
  });
});
