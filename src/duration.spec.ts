import { describe, expect, test } from "vitest";
import { parseDuration, parseSince } from "./duration.js";

describe("parseDuration", () => {
  test.each([
    ["0", 0],
    ["45", 45_000],
    ["45s", 45_000],
    ["2m", 120_000],
    ["1h", 3_600_000],
    ["1d", 86_400_000],
    [" 90s ", 90_000],
  ])("reads %j as %i milliseconds", (input, milliseconds) => {
    expect(parseDuration(input)).toBe(milliseconds);
  });

  test.each(["", "s", "-5s", "1.5m", "5 m", "5ms", "5w", "1e3"])("rejects %j", (input) => {
    expect(() => parseDuration(input)).toThrow("is not a valid duration");
  });

  test.each(["99999999999d", "9".repeat(400)])("rejects %j as too long", (input) => {
    expect(() => parseDuration(input)).toThrow(`"${input}" is too long.`);
  });
});

describe("parseSince", () => {
  const now = new Date("2026-12-16T12:00:00Z");

  test("counts a duration back from now", () => {
    expect(parseSince("10m", now)).toEqual(new Date("2026-12-16T11:50:00Z"));
  });

  test("reads an ISO 8601 time with an offset", () => {
    expect(parseSince("2026-12-16T10:30:00+01:00", now)).toEqual(new Date("2026-12-16T09:30:00Z"));
  });

  test("reads a date as midnight UTC", () => {
    expect(parseSince("2026-12-15", now)).toEqual(new Date("2026-12-15T00:00:00Z"));
  });

  test.each([
    "yesterday",
    "2026-13-45T00:00:00Z",
    "2026-02-30",
    "2026-02-29T10:00:00Z",
    "10 minutes",
  ])("rejects %j", (input) => {
    expect(() => parseSince(input, now)).toThrow("is not a valid");
  });

  test.each(["2026-12-16T09:30", "2026-12-16 09:30:00"])(
    "rejects %j, which has no time zone",
    (input) => {
      expect(() => parseSince(input, now)).toThrow(`"${input}" has no time zone. Add Z for UTC`);
    },
  );

  test.each(["99999999999d", "104249991d"])("rejects %j as too far back", (input) => {
    expect(() => parseSince(input, now)).toThrow(`"${input}" is too long.`);
  });
});
