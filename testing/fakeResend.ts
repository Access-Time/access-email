export interface StoredEmail {
  id: string;
  created_at: string;
  from: string;
  to: string[];
  received_for: string[] | null;
  subject: string;
  cc: string[] | null;
  bcc: string[] | null;
  reply_to: string[] | null;
  text: string | null;
  html: string | null;
  attachments: { id: string; filename: string | null; content_type: string; size: number }[];
}

export interface RecordedRequest {
  url: URL;
  headers: Headers;
}

type QueuedFailure =
  | { kind: "answer"; status: number; body: string }
  | { kind: "network"; code: string | undefined }
  | { kind: "timeout" }
  | { kind: "timeoutDuringBody" };

export const fakeApiKey = "re_fake_full_access_key";

export interface FakeResendOptions {
  /** Answers a list request as if Resend ignored its `to` filter. */
  ignoreToFilter?: boolean;
}

export function createFakeResend(options: FakeResendOptions = {}) {
  const emails: StoredEmail[] = [];
  const requests: RecordedRequest[] = [];
  const queuedFailures: QueuedFailure[] = [];
  let nextId = 1;

  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    requests.push({ url, headers });

    const failure = queuedFailures.shift();
    if (failure?.kind === "network") {
      throw new TypeError("fetch failed", failure.code ? { cause: { code: failure.code } } : {});
    }
    if (failure?.kind === "timeout") {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }
    if (failure?.kind === "timeoutDuringBody") return responseThatTimesOutDuringBody();
    if (failure) return new Response(failure.body, { status: failure.status });
    if (!headers.has("authorization")) {
      return jsonResponse(401, {
        statusCode: 401,
        name: "missing_api_key",
        message: "Missing API Key",
      });
    }
    if (headers.get("authorization") !== `Bearer ${fakeApiKey}`) {
      return jsonResponse(400, {
        statusCode: 400,
        name: "validation_error",
        message: "API key is invalid",
      });
    }
    if (url.pathname === "/emails/receiving") return listResponse(url.searchParams);

    const id = /^\/emails\/receiving\/([^/]+)$/.exec(url.pathname)?.[1];
    const email = emails.find((stored) => stored.id === decodeURIComponent(id ?? ""));
    if (!email) {
      return jsonResponse(404, { statusCode: 404, name: "not_found", message: "Not found." });
    }
    return jsonResponse(200, { object: "email", ...email, headers: {} });
  };

  function listResponse(parameters: URLSearchParams): Response {
    const to = options.ignoreToFilter ? undefined : parameters.get("to")?.split(",");
    const startDate = parameters.get("start_date");
    const limit = Number(parameters.get("limit") ?? 10);
    const data = emails
      .filter((email) => to === undefined || email.to.some((address) => to.includes(address)))
      .filter(
        (email) => startDate === null || Date.parse(email.created_at) >= Date.parse(startDate),
      )
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .slice(0, limit)
      .map(({ text: _text, html: _html, received_for: _receivedFor, ...summary }) => summary);
    return jsonResponse(200, { object: "list", has_more: false, data });
  }

  return {
    fetch,
    requests,
    receive(email: Partial<StoredEmail> & Pick<StoredEmail, "to" | "created_at">): StoredEmail {
      const stored: StoredEmail = {
        received_for: email.to,
        id: `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`,
        from: "Sender <sender@example.com>",
        subject: "Hello",
        cc: null,
        bcc: null,
        reply_to: null,
        text: "Hello there.",
        html: "<p>Hello there.</p>",
        attachments: [],
        ...email,
      };
      emails.push(stored);
      return stored;
    },
    failNext(status: number, body: unknown = { statusCode: status, name: "error" }): void {
      queuedFailures.push({ kind: "answer", status, body: JSON.stringify(body) });
    },
    failNextWithText(status: number, text: string): void {
      queuedFailures.push({ kind: "answer", status, body: text });
    },
    failNextOnNetwork(code?: string): void {
      queuedFailures.push({ kind: "network", code });
    },
    failNextOnTimeout(): void {
      queuedFailures.push({ kind: "timeout" });
    },
    failNextOnTimeoutDuringBody(): void {
      queuedFailures.push({ kind: "timeoutDuringBody" });
    },
  };
}

function responseThatTimesOutDuringBody(): Response {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"object":"list","data":['));
      controller.error(
        new DOMException("The operation was aborted due to timeout", "TimeoutError"),
      );
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export type FakeResend = ReturnType<typeof createFakeResend>;
