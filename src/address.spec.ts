import { describe, expect, test } from "vitest";
import {
  addressFor,
  includesAddressOf,
  includesAnyAddress,
  newAddress,
  parseBaseAddress,
  recipientsFor,
} from "./address.js";

const base = { local: "agents", domain: "example.com" };

describe("parseBaseAddress", () => {
  test.each([
    ["agents@example.com", { local: "agents", domain: "example.com" }],
    [" Agents@Example.COM ", { local: "agents", domain: "example.com" }],
    ["qa.bots_1@xn--bcher-kva.example", { local: "qa.bots_1", domain: "xn--bcher-kva.example" }],
    [`${"a".repeat(32)}@example.com`, { local: "a".repeat(32), domain: "example.com" }],
  ])("reads %j", (input, expected) => {
    expect(parseBaseAddress(input)).toEqual(expected);
  });

  test.each([
    "",
    "agents",
    "@example.com",
    "agents@",
    "agents@localhost",
    "agents+tag@example.com",
    "two words@example.com",
    "agents@bad-.example.com",
    "qa..bots@example.com",
    `${"a".repeat(33)}@example.com`,
  ])("rejects %j", (input) => {
    expect(() => parseBaseAddress(input)).toThrow(
      "The base address is not valid. Give an address without a + tag and with up to 32 characters before the @, such as agents@example.com.",
    );
  });
});

describe("addressFor", () => {
  test("puts an alias after a + in the base address", () => {
    expect(addressFor("signup", base)).toBe("agents+signup@example.com");
  });

  test("lowercases and trims an alias, because Resend matches recipients case-sensitively", () => {
    expect(addressFor("  QA.Bot ", base)).toBe("agents+qa.bot@example.com");
  });

  test("accepts the characters that aliases commonly use", () => {
    expect(addressFor("qa_1.reset-2", base)).toBe("agents+qa_1.reset-2@example.com");
  });

  test("accepts the base address and a full plus address of it", () => {
    expect(addressFor("Agents+QA@Example.com", base)).toBe("agents+qa@example.com");
    expect(addressFor("agents@example.com", base)).toBe("agents@example.com");
  });

  test("works with a base address that has dots and dashes", () => {
    const dotted = { local: "qa.bots-1", domain: "example.com" };
    expect(addressFor("signup", dotted)).toBe("qa.bots-1+signup@example.com");
    expect(addressFor("QA.Bots-1+Signup@example.com", dotted)).toBe("qa.bots-1+signup@example.com");
  });

  test.each(["agents+a+b@example.com", "agents+qa..1@example.com"])(
    "rejects the full address %j, which has a tag that is not a valid alias",
    (input) => {
      expect(() => addressFor(input, base)).toThrow(`"${input}" is not a valid alias.`);
    },
  );

  test.each([
    "someone@example.com",
    "agents+qa@other.example.com",
    "agentsx+qa@example.com",
    "agents+@example.com",
  ])("rejects %j, which is not the base address or a plus address of it", (input) => {
    expect(() => addressFor(input, base)).toThrow(
      `"${input}" is not agents@example.com or a plus address of it. Give an alias, such as signup.`,
    );
  });

  test.each(["", " ", "-qa", "qa.", "qa..1", "q a", "qa!", "qa+more", "ä", "a,b"])(
    "rejects the alias %j",
    (alias) => {
      expect(() => addressFor(alias, base)).toThrow(`"${alias}" is not a valid alias.`);
    },
  );

  test("keeps the part before the @ within 64 characters", () => {
    const longest = "a".repeat(57);
    expect(addressFor(longest, base)).toBe(`agents+${longest}@example.com`);
    expect(() => addressFor(`${longest}a`, base)).toThrow("Use up to 57 letters");
  });
});

describe("recipientsFor", () => {
  test("gives one address for a lowercase alias", () => {
    expect(recipientsFor("qa", base)).toEqual(["agents+qa@example.com"]);
  });

  test("gives the lowercase address and the typed address for a mixed-case alias", () => {
    expect(recipientsFor(" QA-Bot ", base)).toEqual([
      "agents+qa-bot@example.com",
      "agents+QA-Bot@example.com",
    ]);
  });

  test("gives both forms of a mixed-case full address", () => {
    expect(recipientsFor("Agents+QA@Example.com", base)).toEqual([
      "agents+qa@example.com",
      "Agents+QA@Example.com",
    ]);
  });

  test("rejects an alias that is not valid", () => {
    expect(() => recipientsFor("q a", base)).toThrow("is not a valid alias");
  });
});

describe("newAddress", () => {
  const randomId = () => "3f9a2c1d";

  test("adds the random ID to the prefix", () => {
    expect(newAddress("signup", base, randomId)).toBe("agents+signup-3f9a2c1d@example.com");
  });

  test("lowercases the prefix", () => {
    expect(newAddress("SignUp", base, randomId)).toBe("agents+signup-3f9a2c1d@example.com");
  });

  test.each(["sign up", "sign+up", ""])("rejects the prefix %j", (prefix) => {
    expect(() => newAddress(prefix, base, randomId)).toThrow(`"${prefix}" is not a valid prefix.`);
  });

  test("keeps the part before the @ within 64 characters", () => {
    const longest = "a".repeat(48);
    expect(newAddress(longest, base, randomId)).toBe(`agents+${longest}-3f9a2c1d@example.com`);
    expect(() => newAddress(`${longest}a`, base, randomId)).toThrow(
      `"${longest}a" is not a valid prefix. Use up to 48 letters`,
    );
  });

  test("leaves room for a prefix with the longest base address", () => {
    const longBase = parseBaseAddress(`${"a".repeat(32)}@example.com`);
    expect(newAddress("agent", longBase, randomId)).toBe(
      `${"a".repeat(32)}+agent-3f9a2c1d@example.com`,
    );
  });
});

describe("includesAddressOf", () => {
  test.each([
    [["agents+signup@example.com"]],
    [["Agents+SignUp@EXAMPLE.COM"]],
    [["agents@example.com"]],
    [["Agents <agents+qa@example.com>"]],
    [["someone@example.org", "agents+qa@example.com"]],
    [["agents+any+tag@example.com"]],
  ])("finds the base address or a plus address of it in %j", (addresses) => {
    expect(includesAddressOf(addresses, base)).toBe(true);
  });

  test("works with a base address that has dots and dashes", () => {
    const dotted = { local: "qa.bots-1", domain: "example.com" };
    expect(includesAddressOf(["QA.Bots-1+x@example.com"], dotted)).toBe(true);
    expect(includesAddressOf(["qa-bots-1+x@example.com"], dotted)).toBe(false);
  });

  test.each([
    [[]],
    [["support@example.com"]],
    [["agentsx@example.com"]],
    [["agents+qa@other.example.com"]],
    [["agents+qa@example.com.evil.example"]],
    [["agents+@example.com"]],
    [['"<agents+qa@example.com>" <victim@other.example>']],
  ])("finds no base address and no plus address of it in %j", (addresses) => {
    expect(includesAddressOf(addresses, base)).toBe(false);
  });
});

describe("includesAnyAddress", () => {
  const wanted = ["agents+qa@example.com", "agents+QA@example.com"];

  test.each([
    [["agents+qa@example.com"]],
    [["Agents+Qa@EXAMPLE.COM"]],
    [["QA Bot <agents+qa@example.com>"]],
    [["someone@example.org", "agents+qa@example.com"]],
  ])("finds a wanted address in %j", (addresses) => {
    expect(includesAnyAddress(addresses, wanted)).toBe(true);
  });

  test.each([
    [[]],
    [["agents@example.com"]],
    [["agents+qa2@example.com"]],
    [["agents+qa@other.example.com"]],
    [["agents+qa@example.com.evil.example"]],
    [['"<agents+qa@example.com>" <victim@other.example>']],
  ])("finds no wanted address in %j", (addresses) => {
    expect(includesAnyAddress(addresses, wanted)).toBe(false);
  });
});
