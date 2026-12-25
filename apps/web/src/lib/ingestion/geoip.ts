import { isPrivateIp, normalizeIp } from "./ip";
import { Reader, type ReaderModel } from "@maxmind/geoip2-node";

let readerPromise: Promise<ReaderModel | null> | undefined;

export interface GeoResult {
  country: string;
  region: string;
  city: string;
}

const EMPTY_GEO: GeoResult = {
  country: "",
  region: "",
  city: "",
};

/**
 * Lazily opens the MaxMind MMDB database.
 *
 * Returns null when GEOIP_DB_PATH is not configured or the database
 * cannot be opened.
 */
async function getReader(): Promise<ReaderModel | null> {
  if (readerPromise) {
    return readerPromise;
  }

  const dbPath = process.env.GEOIP_DB_PATH;

  if (!dbPath) {
    return null;
  }

  readerPromise = Reader.open(dbPath).catch((error: unknown) => {
    console.warn(
      `[geoip] Could not open database at "${dbPath}". GeoIP is disabled.`,
      error,
    );

    return null;
  });

  return readerPromise;
}

/**
 * Looks up country, region, and city for an IPv4 or IPv6 address.
 *
 * Returns empty strings when:
 * - the IP is private, loopback, link-local, or unavailable;
 * - GEOIP_DB_PATH is not configured;
 * - the MMDB file cannot be opened;
 * - the address is invalid or has no record in the database.
 */
export async function lookupGeo(ip: string): Promise<GeoResult> {
  const normalizedIp = normalizeIp(ip);

  if (isPrivateIp(normalizedIp)) {
    return EMPTY_GEO;
  }

  const reader = await getReader();

  if (!reader) {
    return EMPTY_GEO;
  }

  try {
    const result = reader.city(normalizedIp);

    return {
      country: result.country?.isoCode ?? "",
      region: result.subdivisions?.[0]?.names?.en ?? "",
      city: result.city?.names?.en ?? "",
    };
  } catch {
    return EMPTY_GEO;
  }
}
