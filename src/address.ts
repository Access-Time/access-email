import { CliError } from "./cliError.js";

export interface BaseAddress {
  local: string;
  domain: string;
}

const maxLocalLength = 64;
const maxBaseLocalLength = 32;
const localPattern = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
const allowedCharacters =
  "letters, digits, and . _ - characters. Start and end with a letter or digit, with no two dots in a row.";
const domainLabel = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const domainPattern = new RegExp(`^${domainLabel}(?:\\.${domainLabel})+$`);

export function parseBaseAddress(input: string): BaseAddress {
  const value = input.trim().toLowerCase();
  const at = value.lastIndexOf("@");
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (
    at < 1 ||
    local.length > maxBaseLocalLength ||
    !localPattern.test(local) ||
    domain.length > 253 ||
    !domainPattern.test(domain)
  ) {
    throw new CliError(
      `The base address is not valid. Give an address without a + tag and with up to ${maxBaseLocalLength} characters before the @, such as agents@example.com.`,
    );
  }
  return { local, domain };
}

export function formatBaseAddress(base: BaseAddress): string {
  return `${base.local}@${base.domain}`;
}

export function addressFor(aliasOrAddress: string, base: BaseAddress): string {
  const value = aliasOrAddress.trim().toLowerCase();
  if (!value.includes("@")) return plusAddress(checkAlias(value, aliasOrAddress, base), base);
  if (value === formatBaseAddress(base)) return value;
  const tag = plusTagOf(value, base);
  if (tag === undefined) {
    throw new CliError(
      `"${aliasOrAddress}" is not ${formatBaseAddress(base)} or a plus address of it. Give an alias, such as signup.`,
    );
  }
  checkAlias(tag, aliasOrAddress, base);
  return value;
}

/** Resend matches recipients case-sensitively, and a sender can keep or drop the typed case. */
export function recipientsFor(aliasOrAddress: string, base: BaseAddress): string[] {
  const address = addressFor(aliasOrAddress, base);
  const typed = typedAddress(aliasOrAddress, base);
  return typed === address ? [address] : [address, typed];
}

export function newAddress(prefix: string, base: BaseAddress, randomId: () => string): string {
  const start = prefix.trim().toLowerCase();
  const id = randomId();
  const maxPrefixLength = maxAliasLength(base) - id.length - 1;
  if (!localPattern.test(start) || start.length > maxPrefixLength) {
    throw new CliError(
      `"${prefix}" is not a valid prefix. Use up to ${maxPrefixLength} ${allowedCharacters}`,
    );
  }
  return plusAddress(`${start}-${id}`, base);
}

/** True when an address is the base address or a plus address of it, with any tag. */
export function includesAddressOf(addresses: readonly string[], base: BaseAddress): boolean {
  return addresses.some((entry) => {
    const address = plainAddress(entry);
    return address === formatBaseAddress(base) || plusTagOf(address, base) !== undefined;
  });
}

/** True when an address is one of the wanted addresses, in any letter case. */
export function includesAnyAddress(
  addresses: readonly string[],
  wanted: readonly string[],
): boolean {
  const wantedAddresses = new Set(wanted.map(plainAddress));
  return addresses.some((entry) => wantedAddresses.has(plainAddress(entry)));
}

function maxAliasLength(base: BaseAddress): number {
  return maxLocalLength - base.local.length - 1;
}

function checkAlias(alias: string, input: string, base: BaseAddress): string {
  if (!localPattern.test(alias) || alias.length > maxAliasLength(base)) {
    throw new CliError(
      `"${input}" is not a valid alias. Use up to ${maxAliasLength(base)} ${allowedCharacters}`,
    );
  }
  return alias;
}

function plusAddress(tag: string, base: BaseAddress): string {
  return `${base.local}+${tag}@${base.domain}`;
}

function typedAddress(aliasOrAddress: string, base: BaseAddress): string {
  const value = aliasOrAddress.trim();
  return value.includes("@") ? value : plusAddress(value, base);
}

function plusTagOf(address: string, base: BaseAddress): string | undefined {
  const start = `${base.local}+`;
  const end = `@${base.domain}`;
  if (!address.startsWith(start) || !address.endsWith(end)) return undefined;
  const tag = address.slice(start.length, address.length - end.length);
  return tag.length > 0 ? tag : undefined;
}

/** The address is in the last angle brackets, because a display name can hold brackets too. */
function plainAddress(entry: string): string {
  const start = entry.lastIndexOf("<");
  const end = entry.indexOf(">", start);
  const address = start >= 0 && end > start ? entry.slice(start + 1, end) : entry;
  return address.trim().toLowerCase();
}
