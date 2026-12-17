import { expect, test } from "vitest";
import { createFakeResend, type FakeResendOptions, fakeApiKey } from "../testing/fakeResend.js";
import { createResendApi, type ResendApi } from "./resendApi.js";
import { type WaitRequest, WaitTimeoutError, waitForEmail } from "./waitForEmail.js";

const address = "agents+qa@example.com";
const start = new Date("2026-12-16T12:00:00Z");

function setup(options: FakeResendOptions = {}) {
  const resend = createFakeResend(options);
  const resendApi = createResendApi({ apiKey: fakeApiKey, fetch: resend.fetch, userAgent: "test" });
  const requestTimeouts: Array<number | undefined> = [];
  const api: ResendApi = {
    listReceivedEmails: (query, options) => {
      requestTimeouts.push(options?.timeoutMilliseconds);
      return resendApi.listReceivedEmails(query, options);
    },
    getReceivedEmail: (id, options) => {
      requestTimeouts.push(options?.timeoutMilliseconds);
      return resendApi.getReceivedEmail(id, options);
    },
  };
  let now = start.getTime();
  const sleeps: number[] = [];
  const onSleep: Array<() => void> = [];
  const clock = {
    now: () => new Date(now),
    sleep: async (milliseconds: number) => {
      sleeps.push(milliseconds);
      now += milliseconds;
      onSleep.shift()?.();
    },
  };
  const wait = (request: Partial<WaitRequest> = {}) =>
    waitForEmail(
      api,
      {
        recipients: [address],
        since: new Date("2026-12-16T11:50:00Z"),
        timeoutMilliseconds: 60_000,
        ...request,
      },
      clock,
    );
  const listRequests = () =>
    resend.requests.filter((request) => request.url.pathname === "/emails/receiving");
  return { resend, wait, sleeps, onSleep, listRequests, requestTimeouts };
}

test("gives at once the newest email that arrived after the start time", async () => {
  const { resend, wait, sleeps } = setup();
  resend.receive({ to: [address], created_at: "2026-12-16T11:55:00Z", text: "Code 111111" });
  resend.receive({ to: [address], created_at: "2026-12-16T11:58:00Z", text: "Code 222222" });

  const email = await wait();

  expect(email.text).toBe("Code 222222");
  expect(sleeps).toEqual([]);
});

test("names every recipient form in the timeout message", async () => {
  const { wait } = setup();
  await expect(
    wait({ recipients: [address, "agents+QA@example.com"], timeoutMilliseconds: 0 }),
  ).rejects.toThrow("No email to agents+qa@example.com or agents+QA@example.com arrived");
});

test("asks Resend only for email to the address, after the start time", async () => {
  const { resend, wait, listRequests } = setup();
  resend.receive({ to: [address], created_at: "2026-12-16T11:55:00Z" });
  await wait();
  const parameters = listRequests()[0]?.url.searchParams;
  expect(parameters?.get("to")).toBe(address);
  expect(parameters?.get("start_date")).toBe("2026-12-16T11:50:00Z");
});

test("gives only email to the address, even when Resend does not filter the recipients", async () => {
  const { resend, wait } = setup({ ignoreToFilter: true });
  resend.receive({ to: [address], created_at: "2026-12-16T11:55:00Z", text: "Wanted" });
  resend.receive({ to: ["agents+other@example.com"], created_at: "2026-12-16T11:58:00Z" });
  resend.receive({
    to: ["support@example.com"],
    cc: ["agents@example.com"],
    created_at: "2026-12-16T11:59:00Z",
  });

  expect((await wait()).text).toBe("Wanted");
});

test("gives email that names the address in Cc, in any letter case", async () => {
  const { resend, wait } = setup({ ignoreToFilter: true });
  resend.receive({
    to: ["team@elsewhere.example"],
    cc: ["QA Bot <Agents+QA@example.com>"],
    created_at: "2026-12-16T11:55:00Z",
    text: "Copied",
  });

  expect((await wait()).text).toBe("Copied");
});

test("ignores email that arrived before the start time", async () => {
  const { resend, wait } = setup();
  resend.receive({ to: [address], created_at: "2026-12-16T11:49:59Z" });
  await expect(wait({ timeoutMilliseconds: 0 })).rejects.toThrow(WaitTimeoutError);
});

test("checks every 2 seconds until the email arrives", async () => {
  const { resend, wait, sleeps, onSleep } = setup();
  onSleep.push(
    () => undefined,
    () => undefined,
    () => {
      resend.receive({ to: [address], created_at: "2026-12-16T12:00:05Z", text: "Arrived" });
    },
  );

  const email = await wait();

  expect(email.text).toBe("Arrived");
  expect(sleeps).toEqual([2_000, 2_000, 2_000]);
});

test("gives the newest email from a sender and with a subject, ignoring letter case", async () => {
  const { resend, wait } = setup();
  resend.receive({
    to: [address],
    created_at: "2026-12-16T11:51:00Z",
    from: "Access Pass <no-reply@accesstime.example>",
    subject: "Your sign-in code",
    text: "Wanted",
  });
  resend.receive({
    to: [address],
    created_at: "2026-12-16T11:52:00Z",
    from: "Access Pass <no-reply@accesstime.example>",
    subject: "Welcome",
  });
  resend.receive({
    to: [address],
    created_at: "2026-12-16T11:53:00Z",
    from: "Other <other@example.com>",
    subject: "Your sign-in code",
  });

  const email = await wait({ from: "access pass", subject: "SIGN-IN CODE" });

  expect(email.text).toBe("Wanted");
});

test("stops after the timeout and tells what it looked for", async () => {
  const { wait, sleeps, listRequests } = setup();

  await expect(wait({ timeoutMilliseconds: 5_000, subject: "code" })).rejects.toThrow(
    new WaitTimeoutError(
      'No email to agents+qa@example.com with a subject that contains "code" arrived after 2026-12-16T11:50:00.000Z in 5 seconds of waiting.',
    ),
  );
  expect(sleeps).toEqual([2_000, 2_000, 1_000]);
  expect(listRequests()).toHaveLength(4);
});

test("gives each request the time until the timeout, but at least 5 seconds", async () => {
  const { resend, wait, onSleep, requestTimeouts } = setup();
  onSleep.push(
    () => undefined,
    () => undefined,
    () => undefined,
    () => {
      resend.receive({ to: [address], created_at: "2026-12-16T12:00:08Z" });
    },
  );

  await wait({ timeoutMilliseconds: 8_000 });

  expect(requestTimeouts).toEqual([8_000, 6_000, 5_000, 5_000, 5_000, 5_000]);
});

test("checks once with a timeout of 0", async () => {
  const { wait, sleeps, listRequests } = setup();
  await expect(wait({ timeoutMilliseconds: 0 })).rejects.toThrow("No email to");
  expect(sleeps).toEqual([]);
  expect(listRequests()).toHaveLength(1);
});

test("tries again after a rate limit or a server error", async () => {
  const { resend, wait } = setup();
  resend.receive({ to: [address], created_at: "2026-12-16T11:55:00Z", text: "Found" });
  resend.failNext(429);
  resend.failNext(503);
  const email = await wait();
  expect(email.text).toBe("Found");
});

test("tells the last failure when the timeout comes during failures", async () => {
  const { resend, wait } = setup();
  resend.failNext(429);
  resend.failNext(429);
  await expect(wait({ timeoutMilliseconds: 2_000 })).rejects.toThrow(
    "The last check failed: Resend refused the request because of its rate limit.",
  );
});

test("stops at once when Resend rejects the API key", async () => {
  const { resend, wait, sleeps } = setup();
  resend.failNext(401, { statusCode: 401, name: "invalid_api_key" });
  await expect(wait()).rejects.toThrow("Resend rejected the API key.");
  expect(sleeps).toEqual([]);
});
