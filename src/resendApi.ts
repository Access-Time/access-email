import { z } from "zod";

const resendApiUrl = "https://api.resend.com";
const requestTimeoutMilliseconds = 30_000;

export interface Attachment {
  id: string;
  filename: string | null;
  contentType: string | null;
  size: number | null;
}

export interface ReceivedEmailSummary {
  id: string;
  receivedAt: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  attachments: Attachment[];
}

export interface ReceivedEmail extends ReceivedEmailSummary {
  receivedFor: string[];
  replyTo: string[];
  text: string | null;
  html: string | null;
}

export interface ListQuery {
  to?: readonly string[];
  since?: Date;
  limit: number;
}

export interface RequestOptions {
  /** Requests stop after 30 seconds, or after this time when it is shorter. */
  timeoutMilliseconds?: number;
}

export interface ResendApi {
  listReceivedEmails(query: ListQuery, options?: RequestOptions): Promise<ReceivedEmailSummary[]>;
  getReceivedEmail(id: string, options?: RequestOptions): Promise<ReceivedEmail>;
}

export type ResendFailure =
  "auth" | "not_found" | "rate_limit" | "unavailable" | "rejected" | "invalid_response";

export class ResendApiError extends Error {
  override readonly name = "ResendApiError";

  constructor(
    readonly failure: ResendFailure,
    message: string,
  ) {
    super(message);
  }

  get transient(): boolean {
    return this.failure === "rate_limit" || this.failure === "unavailable";
  }
}

export interface ResendApiOptions {
  apiKey: string;
  fetch: typeof fetch;
  userAgent: string;
}

const timeSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)))
  .transform((value) => new Date(value).toISOString());

const addressesSchema = z
  .array(z.string())
  .nullish()
  .transform((addresses) => addresses ?? []);

const attachmentSchema = z
  .object({
    id: z.string(),
    filename: z.string().nullish(),
    content_type: z.string().nullish(),
    size: z.number().nullish(),
  })
  .transform(
    (attachment): Attachment => ({
      id: attachment.id,
      filename: attachment.filename ?? null,
      contentType: attachment.content_type ?? null,
      size: attachment.size ?? null,
    }),
  );

const summaryFields = {
  id: z.string().min(1),
  created_at: timeSchema,
  from: z.string(),
  to: addressesSchema,
  cc: addressesSchema,
  bcc: addressesSchema,
  subject: z.string().nullish(),
  attachments: z.array(attachmentSchema).nullish(),
};

const summarySchema = z.object(summaryFields).transform(toSummary);

const listSchema = z.object({ data: z.array(summarySchema) });

const emailSchema = z
  .object({
    ...summaryFields,
    received_for: addressesSchema,
    reply_to: addressesSchema,
    text: z.string().nullish(),
    html: z.string().nullish(),
  })
  .transform(
    (email): ReceivedEmail => ({
      ...toSummary(email),
      receivedFor: email.received_for,
      replyTo: email.reply_to,
      text: email.text ?? null,
      html: email.html ?? null,
    }),
  );

const errorBodySchema = z.object({ name: z.string().optional(), message: z.string().optional() });

export function createResendApi(options: ResendApiOptions): ResendApi {
  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    notFound: string,
    requestOptions: RequestOptions = {},
  ): Promise<T> {
    const timeout = Math.min(
      requestTimeoutMilliseconds,
      requestOptions.timeoutMilliseconds ?? requestTimeoutMilliseconds,
    );
    const response = await send(path, timeout);
    const body = await readJson(response, timeout);
    if (!response.ok) throw failureFor(response.status, body, notFound);
    const result = schema.safeParse(body);
    if (!result.success) {
      throw new ResendApiError(
        "invalid_response",
        "Resend sent a response that access-email does not understand. Update access-email, or report the problem.",
      );
    }
    return result.data;
  }

  async function send(path: string, timeout: number): Promise<Response> {
    try {
      return await options.fetch(`${resendApiUrl}${path}`, {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${options.apiKey}`,
          "User-Agent": options.userAgent,
        },
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      throw new ResendApiError(
        "unavailable",
        `Could not reach the Resend API (${networkReason(error, timeout)}). Check the network connection, then try again.`,
      );
    }
  }

  return {
    async listReceivedEmails(query, requestOptions) {
      const parameters = new URLSearchParams({ limit: String(query.limit) });
      if (query.to !== undefined) parameters.set("to", query.to.join(","));
      if (query.since !== undefined) parameters.set("start_date", wholeSecondTime(query.since));
      const list = await request(
        `/emails/receiving?${parameters}`,
        listSchema,
        "Resend did not find the received email list.",
        requestOptions,
      );
      return list.data.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    },

    async getReceivedEmail(id, requestOptions) {
      return request(
        `/emails/receiving/${encodeURIComponent(id)}?html_format=cid`,
        emailSchema,
        `Resend has no received email with the ID ${id}. Find the ID with \`access-email list\`.`,
        requestOptions,
      );
    },
  };
}

function toSummary(email: {
  id: string;
  created_at: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject?: string | null | undefined;
  attachments?: Attachment[] | null | undefined;
}): ReceivedEmailSummary {
  return {
    id: email.id,
    receivedAt: email.created_at,
    from: email.from,
    to: email.to,
    cc: email.cc,
    bcc: email.bcc,
    subject: email.subject ?? "",
    attachments: email.attachments ?? [],
  };
}

async function readJson(response: Response, timeout: number): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    throw new ResendApiError(
      "unavailable",
      `Could not read the answer of the Resend API (${networkReason(error, timeout)}). Check the network connection, then try again.`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function failureFor(status: number, body: unknown, notFound: string): ResendApiError {
  const parsed = errorBodySchema.safeParse(body);
  const name = parsed.success ? parsed.data.name : undefined;
  const message = parsed.success ? parsed.data.message : undefined;
  if (name === "restricted_api_key") {
    return new ResendApiError(
      "auth",
      "The Resend API key can only send email. Reading received email needs a full access key. Run `access-email setup` with one.",
    );
  }
  if (
    status === 401 ||
    name === "invalid_api_key" ||
    name === "missing_api_key" ||
    isInvalidKeyValidationError(name, message)
  ) {
    return new ResendApiError(
      "auth",
      "Resend rejected the API key. Run `access-email setup` with a valid full access key.",
    );
  }
  if (status === 404) return new ResendApiError("not_found", notFound);
  if (status === 429) {
    return new ResendApiError(
      "rate_limit",
      "Resend refused the request because of its rate limit. Wait a moment, then try again.",
    );
  }
  if (status >= 500) {
    return new ResendApiError(
      "unavailable",
      `The Resend API had a server error (${status}). Try again in a moment.`,
    );
  }
  const code = name === undefined ? `${status}` : `${status} ${name}`;
  return new ResendApiError(
    "rejected",
    `The Resend API rejected the request (${code})${message ? `: ${message}` : "."}`,
  );
}

// Resend answers an unknown key with 400 validation_error "API key is invalid", not invalid_api_key.
function isInvalidKeyValidationError(name: string | undefined, message: string | undefined) {
  return name === "validation_error" && message !== undefined && /\bapi key\b/i.test(message);
}

function networkReason(error: unknown, timeout: number): string {
  if (error instanceof Error && error.name === "TimeoutError") {
    const seconds = Math.ceil(timeout / 1000);
    return `no answer in ${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  }
  const cause = error instanceof Error ? error.cause : undefined;
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    if (typeof cause.code === "string") return cause.code;
  }
  return "network error";
}

function wholeSecondTime(time: Date): string {
  return new Date(Math.floor(time.getTime() / 1000) * 1000).toISOString().replace(".000Z", "Z");
}
