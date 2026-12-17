import type { Attachment, ReceivedEmail, ReceivedEmailSummary } from "./resendApi.js";

export type BodyPart = "text" | "html";

const controlCharacters = /[\p{Cc}\u2028\u2029]+/gu;
const lineBreaks = /\r\n?|[\u2028\u2029]/g;
const controlCharactersExceptTabAndNewline = /(?![\t\n])\p{Cc}/gu;

export function formatEmailList(emails: readonly ReceivedEmailSummary[]): string {
  return emails
    .map((email) =>
      [email.id, email.receivedAt, email.from, email.subject || "(no subject)"]
        .map(oneLine)
        .join("  "),
    )
    .map((line) => `${line}\n`)
    .join("");
}

export function formatEmail(email: ReceivedEmail, part: BodyPart): string {
  const headers = [
    ["ID", email.id],
    ["Received", email.receivedAt],
    ["From", email.from],
    ["To", email.to.join(", ")],
    ["Cc", email.cc.join(", ")],
    ["Reply-To", email.replyTo.join(", ")],
    ["Subject", email.subject || "(no subject)"],
    ["Attachments", email.attachments.map(formatAttachment).join(", ")],
  ]
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}: ${oneLine(value ?? "")}\n`)
    .join("");
  return `${headers}\n${ensureNewline(printable(body(email, part)))}`;
}

function body(email: ReceivedEmail, part: BodyPart): string {
  if (part === "html") return email.html ?? "(This email has no HTML part.)";
  if (email.text !== null) return email.text;
  if (email.html !== null) {
    return `(This email has no plain-text part. Its HTML part follows.)\n${email.html}`;
  }
  return "(This email has no body.)";
}

function formatAttachment(attachment: Attachment): string {
  const details = [
    attachment.contentType,
    attachment.size === null ? null : `${attachment.size} bytes`,
  ]
    .filter((detail) => detail !== null)
    .join(", ");
  const name = attachment.filename ?? attachment.id;
  return details ? `${name} (${details})` : name;
}

/** A sender controls these values, so a line break could forge a header line or a list row. */
function oneLine(value: string): string {
  return value.replace(controlCharacters, " ");
}

/** Keeps the lines of a body, but drops terminal escape sequences and other control characters. */
function printable(text: string): string {
  return text.replace(lineBreaks, "\n").replace(controlCharactersExceptTabAndNewline, "");
}

function ensureNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}
