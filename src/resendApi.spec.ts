import { describe, expect, test } from "vitest";
import { createFakeResend, type FakeResend, fakeApiKey } from "../testing/fakeResend.js";
import { createResendApi, type ResendApi, ResendApiError } from "./resendApi.js";

function setup(apiKey = fakeApiKey) {
  const resend = createFakeResend();
  const api = createResendApi({ apiKey, fetch: resend.fetch, userAgent: "access-email/1.2.3" });
  return { resend, api };
}

async function failure(promise: Promise<unknown>): Promise<ResendApiError> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof ResendApiError)) throw new Error("Expected a ResendApiError.");
  return error;
}

describe("listReceivedEmails", () => {
  test("asks the receiving endpoint with the API key and the user agent", async () => {
    const { resend, api } = setup();
    await api.listReceivedEmails({ limit: 5 });
    const request = resend.requests[0];
    expect(request?.url.origin).toBe("https://api.resend.com");
    expect(request?.url.pathname).toBe("/emails/receiving");
    expect(request?.url.searchParams.get("limit")).toBe("5");
    expect(request?.url.searchParams.has("to")).toBe(false);
    expect(request?.headers.get("authorization")).toBe(`Bearer ${fakeApiKey}`);
    expect(request?.headers.get("user-agent")).toBe("access-email/1.2.3");
  });

  test("filters by recipients and by a start time in whole seconds", async () => {
    const { resend, api } = setup();
    await api.listReceivedEmails({
      to: ["agents+qa@example.com", "agents+QA@example.com"],
      since: new Date("2026-12-16T09:30:15.999Z"),
      limit: 100,
    });
    const parameters = resend.requests[0]?.url.searchParams;
    expect(parameters?.get("to")).toBe("agents+qa@example.com,agents+QA@example.com");
    expect(parameters?.get("start_date")).toBe("2026-12-16T09:30:15Z");
  });

  test("gives summaries newest first, with times in ISO 8601 UTC", async () => {
    const { resend, api } = setup();
    resend.receive({ to: ["a@x.example"], created_at: "2026-12-16 09:00:00.123456+00" });
    resend.receive({
      to: ["b@x.example"],
      cc: ["cc@x.example"],
      bcc: ["bcc@x.example"],
      created_at: "2026-12-16T10:00:00+01:00",
      subject: "Code",
      attachments: [{ id: "att", filename: "a.pdf", content_type: "application/pdf", size: 10 }],
    });
    resend.receive({ to: ["c@x.example"], created_at: "2026-12-16T09:30:00Z" });

    const emails = await api.listReceivedEmails({ limit: 10 });

    expect(emails.map((email) => email.receivedAt)).toEqual([
      "2026-12-16T09:30:00.000Z",
      "2026-12-16T09:00:00.123Z",
      "2026-12-16T09:00:00.000Z",
    ]);
    expect(emails[2]).toEqual({
      id: expect.any(String),
      receivedAt: "2026-12-16T09:00:00.000Z",
      from: "Sender <sender@example.com>",
      to: ["b@x.example"],
      cc: ["cc@x.example"],
      bcc: ["bcc@x.example"],
      subject: "Code",
      attachments: [{ id: "att", filename: "a.pdf", contentType: "application/pdf", size: 10 }],
    });
  });

  test("rejects a response with a time that is not a time", async () => {
    const { resend, api } = setup();
    resend.receive({ to: ["a@x.example"], created_at: "sometime" });
    const error = await failure(api.listReceivedEmails({ limit: 10 }));
    expect(error.failure).toBe("invalid_response");
  });
});

describe("getReceivedEmail", () => {
  test("gives the bodies and keeps inline images as cid references", async () => {
    const { resend, api } = setup();
    const stored = resend.receive({
      to: ["agents+qa@example.com"],
      created_at: "2026-12-16T09:00:00Z",
      cc: ["cc@example.com"],
      received_for: ["forwarded@example.com"],
      reply_to: ["reply@example.com"],
      text: "Your code is 123456.",
      html: "<p>Your code is <b>123456</b>.</p>",
    });

    const email = await api.getReceivedEmail(stored.id);

    expect(resend.requests[0]?.url.searchParams.get("html_format")).toBe("cid");
    expect(email).toMatchObject({
      id: stored.id,
      to: ["agents+qa@example.com"],
      cc: ["cc@example.com"],
      receivedFor: ["forwarded@example.com"],
      replyTo: ["reply@example.com"],
      text: "Your code is 123456.",
      html: "<p>Your code is <b>123456</b>.</p>",
    });
  });

  test("gives empty lists and null bodies for missing parts", async () => {
    const { resend, api } = setup();
    const stored = resend.receive({ to: ["qa@x.example"], created_at: "2026-12-16T09:00:00Z" });
    stored.received_for = null;
    stored.text = null;
    stored.html = null;
    const email = await api.getReceivedEmail(stored.id);
    expect(email).toMatchObject({
      cc: [],
      bcc: [],
      receivedFor: [],
      replyTo: [],
      text: null,
      html: null,
    });
  });

  test("encodes the ID in the path", async () => {
    const { resend, api } = setup();
    await failure(api.getReceivedEmail("../../domains"));
    expect(resend.requests[0]?.url.pathname).toBe("/emails/receiving/..%2F..%2Fdomains");
  });

  test("names the ID that Resend does not know", async () => {
    const { api } = setup();
    const error = await failure(api.getReceivedEmail("missing-id"));
    expect(error.failure).toBe("not_found");
    expect(error.message).toBe(
      "Resend has no received email with the ID missing-id. Find the ID with `access-email list`.",
    );
  });
});

describe("failures", () => {
  test("reports an unknown key as Resend answers it, without showing the key", async () => {
    const { api } = setup("re_wrong_secret_key");
    const error = await failure(api.listReceivedEmails({ limit: 1 }));
    expect(error.failure).toBe("auth");
    expect(error.transient).toBe(false);
    expect(error.message).toBe(
      "Resend rejected the API key. Run `access-email setup` with a valid full access key.",
    );
    expect(error.message).not.toContain("re_wrong_secret_key");
  });

  test.each([
    { status: 401, name: "missing_api_key" },
    { status: 403, name: "invalid_api_key" },
  ])("reports the documented $name answer as a rejected key", async ({ status, name }) => {
    const { resend, api } = setup();
    resend.failNext(status, { statusCode: status, name, message: "Key problem." });
    const error = await failure(api.listReceivedEmails({ limit: 1 }));
    expect(error.failure).toBe("auth");
  });

  test("tells that a sending-only key cannot read received email", async () => {
    const { resend, api } = setup();
    resend.failNext(401, { statusCode: 401, name: "restricted_api_key", message: "Restricted." });
    const error = await failure(api.listReceivedEmails({ limit: 1 }));
    expect(error.failure).toBe("auth");
    expect(error.message).toContain("needs a full access key");
  });

  test.each([
    { status: 429, failure: "rate_limit", transient: true },
    { status: 500, failure: "unavailable", transient: true },
    { status: 503, failure: "unavailable", transient: true },
    { status: 422, failure: "rejected", transient: false },
  ])("classifies HTTP $status as $failure", async ({ status, failure: kind, transient }) => {
    const { resend, api } = setup();
    resend.failNext(status);
    const error = await failure(api.listReceivedEmails({ limit: 1 }));
    expect(error.failure).toBe(kind);
    expect(error.transient).toBe(transient);
  });

  test("gives the reason that Resend sends for a rejected request", async () => {
    const { resend, api } = setup();
    resend.failNext(422, { statusCode: 422, name: "validation_error", message: "Bad `to`." });
    const error = await failure(api.listReceivedEmails({ limit: 1 }));
    expect(error.message).toBe(
      "The Resend API rejected the request (422 validation_error): Bad `to`.",
    );
  });

  test("handles an error answer that is not JSON", async () => {
    const { resend, api } = setup();
    resend.failNextWithText(502, "<html>Bad gateway</html>");
    const error = await failure(api.listReceivedEmails({ limit: 1 }));
    expect(error.failure).toBe("unavailable");
    expect(error.message).toBe("The Resend API had a server error (502). Try again in a moment.");
  });

  test("names the network error code when Resend cannot be reached", async () => {
    const { resend, api } = setup();
    resend.failNextOnNetwork("ENOTFOUND");
    const error = await failure(api.listReceivedEmails({ limit: 1 }));
    expect(error.failure).toBe("unavailable");
    expect(error.transient).toBe(true);
    expect(error.message).toBe(
      "Could not reach the Resend API (ENOTFOUND). Check the network connection, then try again.",
    );
  });

  test.each([
    [
      "a request timeout",
      "no answer in 30 seconds",
      (resend: FakeResend) => resend.failNextOnTimeout(),
    ],
    [
      "a network error without a code",
      "network error",
      (resend: FakeResend) => resend.failNextOnNetwork(),
    ],
  ])("names %s as a transient failure", async (_case, reason, fail) => {
    const { resend, api } = setup();
    fail(resend);
    const error = await failure(api.listReceivedEmails({ limit: 1 }));
    expect(error.transient).toBe(true);
    expect(error.message).toBe(
      `Could not reach the Resend API (${reason}). Check the network connection, then try again.`,
    );
  });
});

describe("request time limit", () => {
  function hangingApi(): ResendApi {
    const fetch = (_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    return createResendApi({ apiKey: fakeApiKey, fetch, userAgent: "test" });
  }

  test.each([
    ["list", (api: ResendApi) => api.listReceivedEmails({ limit: 1 }, { timeoutMilliseconds: 20 })],
    ["read", (api: ResendApi) => api.getReceivedEmail("id", { timeoutMilliseconds: 20 })],
  ])("stops a %s request after the given time", async (_request, call) => {
    const error = await failure(call(hangingApi()));
    expect(error.transient).toBe(true);
    expect(error.message).toBe(
      "Could not reach the Resend API (no answer in 1 second). Check the network connection, then try again.",
    );
  });

  test("names a timeout while the answer arrives as a transient failure", async () => {
    const { resend, api } = setup();
    resend.failNextOnTimeoutDuringBody();
    const error = await failure(
      api.listReceivedEmails({ limit: 1 }, { timeoutMilliseconds: 5_000 }),
    );
    expect(error.transient).toBe(true);
    expect(error.message).toBe(
      "Could not read the answer of the Resend API (no answer in 5 seconds). Check the network connection, then try again.",
    );
  });

  test.each([
    [undefined, 30],
    [60_000, 30],
    [5_000, 5],
  ])("with the time limit %j, waits at most %i seconds", async (timeoutMilliseconds, seconds) => {
    const { resend, api } = setup();
    resend.failNextOnTimeout();
    const options = timeoutMilliseconds === undefined ? {} : { timeoutMilliseconds };
    const error = await failure(api.listReceivedEmails({ limit: 1 }, options));
    expect(error.message).toContain(`(no answer in ${seconds} seconds)`);
  });
});
