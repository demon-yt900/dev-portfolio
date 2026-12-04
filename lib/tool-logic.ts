/**
 * Pure logic for the developer tools. Kept separate from React so the
 * regression tests can exercise the exact behaviour the UI uses.
 */

export type NumberBaseRows = {
  Binary: string;
  Octal: string;
  Decimal: string;
  Hexadecimal: string;
};

const BASE_PATTERNS: Record<number, RegExp> = {
  2: /^[01]+$/,
  8: /^[0-7]+$/,
  10: /^[0-9]+$/,
  16: /^[0-9a-f]+$/i,
};

/**
 * Parse an integer in the selected base using BigInt, so values beyond
 * Number.MAX_SAFE_INTEGER keep every digit. Invalid digits for the selected
 * base are rejected instead of being silently truncated by parseInt.
 */
export function parseNumberBase(raw: string, base: number): NumberBaseRows {
  const pattern = BASE_PATTERNS[base];
  if (!pattern) throw new Error("Unsupported base. Choose binary, octal, decimal or hexadecimal.");

  const clean = raw.trim().replace(/^0x/i, "");
  if (!clean) throw new Error("Enter a number.");

  const negative = clean.startsWith("-");
  const digits = negative ? clean.slice(1) : clean;
  if (!digits) throw new Error("Enter a number.");
  if (!pattern.test(digits)) {
    throw new Error("That digit is not valid for the selected base.");
  }

  const prefixed =
    base === 2 ? `0b${digits}` : base === 8 ? `0o${digits}` : base === 16 ? `0x${digits}` : digits;

  let value: bigint;
  try {
    value = BigInt(prefixed);
  } catch {
    throw new Error("Could not parse that number.");
  }

  const signed = negative ? -value : value;
  return {
    Binary: signed.toString(2),
    Octal: signed.toString(8),
    Decimal: signed.toString(10),
    Hexadecimal: signed.toString(16).toUpperCase(),
  };
}

/** Escape character data for XML output. */
export function escapeXmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Escape an XML attribute value (including both quote styles). */
export function escapeXmlAttr(value: string): string {
  return escapeXmlText(value).replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** Escape the closing sequence inside a CDATA section. */
export function escapeCdata(value: string): string {
  return value.replace(/]]>/g, "]]]]><![CDATA[>");
}

/** Pretty-print JSON. A tab indent is passed through as a real tab. */
export function formatJson(input: string, indent: number | "\t"): string {
  const parsed = JSON.parse(input);
  return JSON.stringify(parsed, null, indent);
}

/** Minify JSON without changing values. */
export function minifyJson(input: string): string {
  return JSON.stringify(JSON.parse(input));
}
