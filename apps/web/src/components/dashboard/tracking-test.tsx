"use client";

import { useEffect, useState } from "react";
import { Badge, Button } from "@tidemeter/ui";
import { testLink, type TestResult } from "@/lib/tracking";

interface Test {
  testId: string;
  expiresAt: string;
}

const retryMessage = "Could not load test events. Retrying…";

const descriptions = {
  "excluded-ip":
    "Excluded by an IP rule. Check private networks, proxy headers and website exclusions.",
  bot: "Excluded as automated traffic. Try a regular browser.",
  "invalid-url": "The page URL is invalid or too long after masking.",
  manual: "Script detected. Automatic pageviews are turned off.",
};

export function TestResults({ events }: { events: TestResult[] }) {
  if (!events.length)
    return (
      <div role="status" className="space-y-1">
        <strong>Waiting for the script</strong>
        <p>
          Open the test page and try a tracked action. If nothing arrives, check
          the website ID, domain, Do Not Track, blocking extensions and content
          security policy.
        </p>
      </div>
    );

  return (
    <div className="space-y-2">
      <div role="status" className="flex flex-wrap items-center gap-2">
        <Badge variant="success">Script detected in test</Badge>
        <span>Latest 10 results · newest first</span>
      </div>
      <p className="text-xs">
        Tests check property names only. Values stay in the browser.
      </p>
      <ol className="max-h-72 divide-y divide-gray-200 overflow-auto dark:divide-gray-700">
        {events.map((event, index) => (
          <li
            key={event.at + index}
            className="space-y-1 py-2 [overflow-wrap:anywhere]"
          >
            <p className="flex flex-wrap gap-x-2 text-xs">
              <time dateTime={event.at}>
                {new Date(event.at).toLocaleTimeString()}
              </time>
              <span>{event.hostname}</span>
            </p>
            {event.outcome === "accepted" ? (
              <>
                <p>
                  <strong className="text-gray-900 dark:text-gray-100">
                    {event.name}
                  </strong>{" "}
                  · <code>{event.path}</code>
                </p>
                {event.accepted.length > 0 && (
                  <p>Allowed properties · {event.accepted.join(", ")}</p>
                )}
                {event.excluded > 0 && (
                  <p className="text-amber-700 dark:text-amber-400">
                    {event.excluded} excluded by privacy settings
                  </p>
                )}
              </>
            ) : (
              <p>{descriptions[event.outcome]}</p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function TrackingTest({
  endpoint,
  domain,
  disabled,
}: {
  endpoint: string;
  domain: string;
  disabled: boolean;
}) {
  const [test, setTest] = useState<Test | null>(null);
  const [target, setTarget] = useState("");
  const [events, setEvents] = useState<TestResult[]>([]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const href = test && testLink(target, domain, test.testId);

  async function toggle() {
    setPending(true);
    setMessage("");
    try {
      if (test) {
        const response = await fetch(endpoint, {
          method: "DELETE",
          credentials: "include",
          headers: { "x-tidemeter-test": test.testId },
        });
        if (!response.ok) throw new Error();
        setTest(null);
        setEvents([]);
        setMessage(
          "Test stopped. Close the test tab to resume normal tracking.",
        );
      } else {
        const response = await fetch(endpoint, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        if (!response.ok) throw new Error();
        setTarget(`https://${domain}/`);
        setTest(await response.json());
      }
    } catch {
      setMessage(
        test
          ? "Could not stop the test. Close the test tab and retry."
          : "Could not start a test. Check your access and the saved website domain.",
      );
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    if (!test) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    function end() {
      setTest(null);
      setEvents([]);
      setMessage(
        "The test ended. Close the test tab before tracking normally.",
      );
    }
    async function read(testId: string) {
      try {
        const response = await fetch(endpoint, {
          headers: { "x-tidemeter-test": testId },
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes(response.status)) return end();
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        setEvents(data.events);
        setMessage((previous) => (previous === retryMessage ? "" : previous));
      } catch {
        if (controller.signal.aborted) return;
        setMessage(retryMessage);
      }
      timer = setTimeout(() => read(testId), 2500);
    }
    void read(test.testId);
    // The server enforces expiry. Bound retries even when it is unreachable.
    const expiry = setTimeout(end, 10 * 60_000);
    return () => {
      controller.abort();
      clearTimeout(timer);
      clearTimeout(expiry);
    };
  }, [test, endpoint]);

  return (
    <div className="space-y-3 border-t border-gray-200 pt-4 text-gray-600 dark:border-gray-800 dark:text-gray-400">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-44 flex-1">
          {test ? (
            <>
              Private test ends at{" "}
              {new Date(test.expiresAt).toLocaleTimeString()}. Close the test
              tab when finished.
            </>
          ) : (
            "Test your site for 10 minutes without adding visits or events to your reports."
          )}
        </p>
        <Button
          size="sm"
          variant="secondary"
          disabled={!test && disabled}
          loading={pending}
          onClick={toggle}
        >
          {test ? "Stop test" : "Start private test"}
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
      {test && (
        <>
          <div className="space-y-2 rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
            <label className="block font-medium" htmlFor="test-page">
              Page to test
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="url"
                id="test-page"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="min-w-0 flex-auto rounded-lg border border-gray-300 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-950"
              />
              {href && (
                <a
                  className="rounded-lg bg-primary-600 px-3 py-2 font-medium text-white hover:bg-primary-700"
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open test page ↗
                </a>
              )}
            </div>
            {!href && (
              <p role="alert">
                Use an HTTP or HTTPS page on {domain} or one of its subdomains.
                Remove any #fragment from the URL.
              </p>
            )}
            <p className="text-xs leading-5">
              Use the latest t.js and keep this link private. Stay in the test
              tab on the same origin. If tab storage is blocked, only test the
              first page. Your site still processes orders and form submissions.
            </p>
          </div>
          <TestResults events={events} />
        </>
      )}
    </div>
  );
}
