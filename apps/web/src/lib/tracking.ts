// The collector, test links and the status panel use the same domain boundary.
export function matchesWebsite(hostname: string, domain: string) {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

export function validDomain(domain: string) {
  try {
    const url = new URL(`https://${domain}`);
    return (
      url.hostname === domain &&
      domain.length <= 253 &&
      (domain.startsWith("[") ||
        domain
          .split(".")
          .every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)))
    );
  } catch {
    return false;
  }
}

export function testLink(input: string, domain: string, testId: string) {
  try {
    const url = new URL(input);
    if (
      !validDomain(domain) ||
      !matchesWebsite(url.hostname, domain) ||
      !["https:", "http:"].includes(url.protocol) ||
      url.hash ||
      url.username ||
      url.password
    )
      return null;
    url.searchParams.set("tm_test", "1");
    url.hash = "tm-test=" + testId;
    return url.href;
  } catch {
    return null;
  }
}

export type TestResult = {
  at: string;
  hostname: string;
} & (
  | { outcome: "excluded-ip" | "bot" | "invalid-url" | "manual" }
  | {
      outcome: "accepted";
      name: string;
      path: string;
      accepted: string[];
      excluded: number;
    }
);
