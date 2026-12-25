import { BlockList, isIP } from "node:net";
import { list } from "./privacy";

// Use the same trusted proxy hop for collection and "Add my IP".
export function getClientIp(headers: Headers) {
  const hops = Math.max(0, Number(process.env.TRUSTED_PROXY_HOPS ?? "1") || 0);
  const forwarded = headers.get("x-forwarded-for");
  if (hops && forwarded) {
    const ips = forwarded
      .split(",")
      .map((ip) => ip.trim())
      .filter(Boolean);
    if (ips.length) return ips.at(-hops) ?? ips[0];
  }
  return headers.get("x-real-ip")?.trim() ?? "";
}

export function blockList(entries: string[]) {
  const block = new BlockList();
  for (const entry of entries) {
    const [address, bits, extra] = entry.split("/");
    const version = isIP(address);
    const width = version === 4 ? 32 : 128;
    const prefix = bits === undefined ? width : Number(bits);
    if (
      !version ||
      extra !== undefined ||
      (bits !== undefined && !/^\d+$/.test(bits)) ||
      prefix > width
    ) {
      throw new Error(
        "EXCLUDED_IPS must contain valid IP addresses or CIDR ranges",
      );
    }
    block.addSubnet(address, prefix, version === 4 ? "ipv4" : "ipv6");
  }
  return block;
}

const privateIps = blockList([
  "0.0.0.0",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "::",
  "::1",
  "fc00::/7",
  "fe80::/10",
]);

// Proxy headers may contain an IPv4 port or a bracketed IPv6 address.
export function normalizeIp(value: string) {
  const ip = value.trim();
  const address =
    ip.match(/^\[([^\]]+)\](?::\d+)?$/)?.[1] ??
    ip.match(/^(\d+\.\d+\.\d+\.\d+):\d+$/)?.[1] ??
    ip;
  return address.replace(/^::ffff:(?=\d+\.)/i, "");
}

export function isPrivateIp(ip: string) {
  const version = isIP(ip);
  return !version || privateIps.check(ip, version === 6 ? "ipv6" : "ipv4");
}

export function trafficExclusions() {
  const excluded = blockList(list(process.env.EXCLUDED_IPS));
  const excludePrivate = process.env.EXCLUDE_PRIVATE_IPS !== "false";
  return (ip: string, websiteIps?: BlockList) => {
    const version = isIP(ip);
    const family = version === 6 ? "ipv6" : "ipv4";
    return (
      !version ||
      (excludePrivate && isPrivateIp(ip)) ||
      excluded.check(ip, family) ||
      websiteIps?.check(ip, family) === true
    );
  };
}
