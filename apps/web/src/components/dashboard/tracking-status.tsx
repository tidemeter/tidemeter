"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@tidemeter/ui";
import { matchesWebsite, validDomain } from "@/lib/tracking";
import { TrackingTest } from "./tracking-test";

type Status = {
  enabled: boolean;
  canTest: boolean;
  domain: string;
  lastTrackerAt: string | null;
  lastPageviewAt: string | null;
  lastHostname: string | null;
  customEvents: number;
  excludedProperties: number;
};

function TimeAgo({ at }: { at: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(at)) / 1000));
  const unit =
    seconds < 60
      ? "second"
      : seconds < 3600
        ? "minute"
        : seconds < 86400
          ? "hour"
          : "day";
  const size = { second: 1, minute: 60, hour: 3600, day: 86400 }[unit];
  const count = Math.floor(seconds / size);
  return (
    <time dateTime={at} title={new Date(at).toLocaleString()}>
      {seconds < 5
        ? "Just now"
        : `${count} ${unit}${count === 1 ? "" : "s"} ago`}
    </time>
  );
}

function Check({
  label,
  tone,
  children,
}: {
  label: string;
  tone: "good" | "neutral" | "warning";
  children: ReactNode;
}) {
  const colors = {
    good: "bg-emerald-500",
    neutral: "bg-gray-400",
    warning: "bg-amber-500",
  };
  return (
    <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="text-gray-600 dark:text-gray-400">{label}</dt>
      <dd className="flex min-w-0 items-center gap-2 font-medium">
        <span
          aria-hidden
          className={`size-2 shrink-0 rounded-full ${colors[tone]}`}
        />
        <span className="break-all">{children}</span>
      </dd>
    </div>
  );
}

export function TrackingChecks({ status }: { status: Status }) {
  const {
    domain,
    lastHostname,
    lastPageviewAt,
    lastTrackerAt,
    customEvents,
    excludedProperties,
  } = status;
  const valid = validDomain(domain);
  const matched = lastHostname && matchesWebsite(lastHostname, domain);
  const domainWarning = !valid || (lastHostname && !matched);
  let domainMessage = `${domain} · Awaiting traffic`;
  if (!valid) domainMessage = "Enter a hostname without a protocol or path";
  else if (matched) domainMessage = `Valid · ${lastHostname}`;
  else if (lastHostname) domainMessage = `Last host differs · ${lastHostname}`;
  return (
    <>
      {!status.enabled && (
        <Badge variant="warning">
          Collection disabled · Historical data only
        </Badge>
      )}
      <dl className="divide-y divide-gray-100 dark:divide-gray-800">
        <Check
          label="Tracking script"
          tone={lastTrackerAt ? "good" : "neutral"}
        >
          {lastTrackerAt ? (
            <>
              Detected · <TimeAgo at={lastTrackerAt} />
            </>
          ) : (
            "No live script signal yet"
          )}
        </Check>
        <Check
          label="Website domain"
          tone={domainWarning ? "warning" : matched ? "good" : "neutral"}
        >
          {domainMessage}
        </Check>
        <Check
          label="Last saved pageview"
          tone={lastPageviewAt ? "good" : "neutral"}
        >
          {lastPageviewAt ? (
            <TimeAgo at={lastPageviewAt} />
          ) : status.enabled ? (
            "Waiting for first pageview"
          ) : (
            "None saved"
          )}
        </Check>
        <Check
          label="Custom events · 24h"
          tone={customEvents ? "good" : "neutral"}
        >
          {customEvents.toLocaleString()} saved
        </Check>
        <Check
          label="Event properties · 24h"
          tone={excludedProperties ? "warning" : "neutral"}
        >
          {excludedProperties.toLocaleString()} excluded by privacy settings
        </Check>
      </dl>
      {status.enabled && !lastPageviewAt && lastTrackerAt && (
        <p className="mt-2 text-gray-600 dark:text-gray-400">
          The script is sending events. Enable automatic pageviews or call{" "}
          <code>tidemeter.track()</code> when a page loads.
        </p>
      )}
      {status.enabled && !lastPageviewAt && !lastTrackerAt && (
        <p className="mt-2 text-gray-600 dark:text-gray-400">
          Install the snippet under{" "}
          <a className="underline" href="#tracking-code">
            Tracking Code
          </a>
          , then open a regular page from a public IP. Allow at least five
          seconds for saving. Private tests never count here.
        </p>
      )}
      {status.enabled && lastPageviewAt && !lastTrackerAt && (
        <p className="mt-2 text-gray-600 dark:text-gray-400">
          Direct API requests and older copies of t.js can save events without a
          script signal. If you host t.js separately, update that copy and
          refresh any cached version.
        </p>
      )}
      {excludedProperties > 0 && (
        <p className="mt-2 text-gray-600 dark:text-gray-400">
          {status.canTest
            ? "Check Allowed event properties under Collection privacy."
            : "Ask the website owner to check Allowed event properties."}{" "}
          Only the number of dropped fields is saved.
        </p>
      )}
    </>
  );
}

export function TrackingStatus({
  publicId,
  isDemo,
  revision,
}: {
  publicId: string;
  isDemo: boolean;
  revision: number;
}) {
  const endpoint = `/api/dashboard/websites/${publicId}/tracking`;
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function read() {
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          credentials: "include",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data: Status = await response.json();
        if (controller.signal.aborted) return;
        setStatus(data);
        setError(false);
        // Help new installations catch the first successful flush. Avoid
        // continuously querying historical events on an open settings page.
        if (!isDemo && data.enabled && !data.lastPageviewAt && ++attempts < 12) {
          timer = setTimeout(read, 10000);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [endpoint, isDemo, refresh, revision]);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Tracking status</CardTitle>
        {isDemo ? (
          <Badge>Example</Badge>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            onClick={() => {
              setLoading(true);
              setRefresh((n) => n + 1);
            }}
          >
            Refresh
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {error ? (
          <p role="alert">
            Could not read saved analytics. Check the database connection and
            refresh.
          </p>
        ) : status ? (
          <TrackingChecks status={status} />
        ) : (
          <p role="status">Checking saved analytics…</p>
        )}
        {(isDemo || status?.canTest) && (
          <TrackingTest
            endpoint={endpoint + "/test"}
            domain={status?.domain ?? ""}
            disabled={isDemo || !status?.enabled || !validDomain(status.domain)}
          />
        )}
      </CardContent>
    </Card>
  );
}
