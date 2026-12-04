import dns from "node:dns";
import net from "node:net";

/**
 * SSRF guard used by /api/proxy.
 *
 * Blocks loopback, private, link-local, multicast, reserved, documentation,
 * benchmarking, NAT64, 6to4 and Teredo ranges. IPv4-mapped IPv6 is unwrapped
 * and re-checked.
 */
function expandIpv6(ip: string): number[] | null {
  let value = ip.toLowerCase();
  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    const v4 = value.slice(lastColon + 1);
    if (!net.isIPv4(v4)) return null;
    const [a, b, c, d] = v4.split(".").map(Number);
    value = `${value.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${(
      (c << 8) |
      d
    ).toString(16)}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  const parsed = groups.map((group) => parseInt(group || "0", 16));
  return parsed.every((n) => Number.isFinite(n) && n >= 0 && n <= 0xffff) ? parsed : null;
}

/**
 * IPv4-mapped and IPv4-compatible IPv6 addresses (for example `::ffff:7f00:1`
 * or `::7f00:1`) encode an IPv4 address in the last 32 bits. Unwrap them so a
 * hexadecimal form cannot bypass the IPv4 checks.
 */
function mappedIpv4(lower: string): string | null {
  const groups = expandIpv6(lower);
  if (!groups) return null;
  const zeroPrefix = groups.slice(0, 5).every((group) => group === 0);
  if (!zeroPrefix || (groups[5] !== 0 && groups[5] !== 0xffff)) return null;
  return `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 192 && b === 88 && c === 99) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    const mapped = mappedIpv4(lower);
    if (mapped) return isPrivateIp(mapped);
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // unique local
    if (/^fe[89ab]/.test(lower)) return true; // link-local
    if (lower.startsWith("ff")) return true; // multicast
    if (lower.startsWith("2001:db8")) return true; // documentation
    if (lower.startsWith("2001:0:") || lower === "2001::") return true; // Teredo
    if (lower.startsWith("2001:2:")) return true; // benchmarking
    if (lower.startsWith("2001:10:") || lower.startsWith("2001:20:")) return true; // ORCHID
    if (lower.startsWith("2002:")) return true; // 6to4 (can encode private IPv4)
    if (lower.startsWith("64:ff9b:")) return true; // NAT64 well-known + local-use
    if (lower.startsWith("100::")) return true; // discard-only
    return false;
  }

  return true;
}

export function blockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa") ||
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host === "instance-data"
  );
}

export function validateUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Enter a valid absolute URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed.");
  }
  if (url.username || url.password) {
    throw new Error("URLs with embedded credentials are not allowed.");
  }
  if (blockedHostname(url.hostname)) {
    throw new Error("Localhost and private hostnames are blocked.");
  }
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(literal) && isPrivateIp(literal)) {
    throw new Error("Private IP addresses are blocked.");
  }
  return url;
}

export async function resolvePublic(
  hostname: string
): Promise<{ address: string; family: number }> {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Private IP addresses are blocked.");
    return { address: host, family: net.isIPv6(host) ? 6 : 4 };
  }

  const addresses = await dns.promises.lookup(host, { all: true, verbatim: true });
  if (!addresses.length) throw new Error("Could not resolve that hostname.");
  const bad = addresses.find((entry) => isPrivateIp(entry.address));
  if (bad) throw new Error("That hostname resolves to a private address, which is blocked.");
  return { address: addresses[0].address, family: addresses[0].family };
}
