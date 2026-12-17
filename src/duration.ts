import { CliError } from "./cliError.js";

const unitMilliseconds: Readonly<Record<string, number>> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};
const durationPattern = /^(\d+)(s|m|h|d)?$/;
const datePattern = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2}))?$/i;
const timeWithoutZonePattern = /^\d{4}-\d{2}-\d{2}[T ][\d:.]+$/i;

export function parseDuration(input: string): number {
  const match = durationPattern.exec(input.trim());
  const multiplier = unitMilliseconds[match?.[2] ?? "s"];
  if (!match?.[1] || multiplier === undefined) {
    throw new CliError(
      `"${input}" is not a valid duration. Use a whole number with s, m, h, or d, such as 90s or 5m.`,
    );
  }
  const milliseconds = Number(match[1]) * multiplier;
  if (!Number.isSafeInteger(milliseconds)) throw tooLong(input);
  return milliseconds;
}

export function parseSince(input: string, now: Date): Date {
  const value = input.trim();
  if (datePattern.test(value)) {
    const time = Date.parse(value);
    if (Number.isNaN(time) || !isCalendarDate(value)) {
      throw new CliError(
        `"${input}" is not a valid date. Give an ISO 8601 time, such as 2026-12-16T09:30:00Z.`,
      );
    }
    return new Date(time);
  }
  if (timeWithoutZonePattern.test(value)) {
    throw new CliError(
      `"${input}" has no time zone. Add Z for UTC or an offset, such as 2026-12-16T09:30:00Z or 2026-12-16T10:30:00+01:00.`,
    );
  }
  if (durationPattern.test(value)) {
    const since = new Date(now.getTime() - parseDuration(value));
    if (Number.isNaN(since.getTime())) throw tooLong(input);
    return since;
  }
  throw new CliError(
    `"${input}" is not a valid time. Give an ISO 8601 time, such as 2026-12-16T09:30:00Z, or a duration before now, such as 10m.`,
  );
}

/** Date.parse accepts a day that does not exist, such as 2026-02-30, and moves it to the next month. */
function isCalendarDate(value: string): boolean {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function tooLong(input: string): CliError {
  return new CliError(`"${input}" is too long. Give a shorter duration, such as 10m.`);
}
