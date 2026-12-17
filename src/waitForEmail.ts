import { includesAnyAddress } from "./address.js";
import { CliError } from "./cliError.js";
import {
  type ReceivedEmail,
  type ReceivedEmailSummary,
  type ResendApi,
  ResendApiError,
} from "./resendApi.js";

const pollIntervalMilliseconds = 2_000;
const pageSize = 100;
const minimumRequestMilliseconds = 5_000;

export class WaitTimeoutError extends CliError {}

export interface WaitRequest {
  recipients: readonly string[];
  since: Date;
  timeoutMilliseconds: number;
  from?: string | undefined;
  subject?: string | undefined;
}

export interface Clock {
  now(): Date;
  sleep(milliseconds: number): Promise<void>;
}

export async function waitForEmail(
  api: ResendApi,
  request: WaitRequest,
  clock: Clock,
): Promise<ReceivedEmail> {
  const deadline = clock.now().getTime() + request.timeoutMilliseconds;
  const timeLeft = () => Math.max(deadline - clock.now().getTime(), minimumRequestMilliseconds);
  let lastError: ResendApiError | undefined;
  for (;;) {
    try {
      const email = await findEmail(api, request, timeLeft);
      if (email) return email;
      lastError = undefined;
    } catch (error) {
      if (!(error instanceof ResendApiError) || !error.transient) throw error;
      lastError = error;
    }
    const remaining = deadline - clock.now().getTime();
    if (remaining <= 0) throw timeoutError(request, lastError);
    await clock.sleep(Math.min(pollIntervalMilliseconds, remaining));
  }
}

/** `timeLeft` gives each request the time until the deadline, but at least 5 seconds. */
async function findEmail(
  api: ResendApi,
  request: WaitRequest,
  timeLeft: () => number,
): Promise<ReceivedEmail | undefined> {
  const summaries = await api.listReceivedEmails(
    { to: request.recipients, since: request.since, limit: pageSize },
    { timeoutMilliseconds: timeLeft() },
  );
  const match = summaries.find((summary) => isMatch(summary, request));
  return match && (await api.getReceivedEmail(match.id, { timeoutMilliseconds: timeLeft() }));
}

function isMatch(summary: ReceivedEmailSummary, request: WaitRequest): boolean {
  const { to, cc, bcc } = summary;
  return (
    includesAnyAddress([...to, ...cc, ...bcc], request.recipients) &&
    Date.parse(summary.receivedAt) >= request.since.getTime() &&
    includesText(summary.from, request.from) &&
    includesText(summary.subject, request.subject)
  );
}

function includesText(value: string, wanted: string | undefined): boolean {
  return wanted === undefined || value.toLowerCase().includes(wanted.toLowerCase());
}

function timeoutError(
  request: WaitRequest,
  lastError: ResendApiError | undefined,
): WaitTimeoutError {
  const filters = [
    request.from === undefined ? undefined : `from "${request.from}"`,
    request.subject === undefined ? undefined : `with a subject that contains "${request.subject}"`,
  ].filter((filter) => filter !== undefined);
  const email = ["No email to", request.recipients.join(" or "), ...filters].join(" ");
  const seconds = Math.round(request.timeoutMilliseconds / 1000);
  const lastFailure = lastError ? ` The last check failed: ${lastError.message}` : "";
  return new WaitTimeoutError(
    `${email} arrived after ${request.since.toISOString()} in ${seconds} seconds of waiting.${lastFailure}`,
  );
}
