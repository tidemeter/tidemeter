"use client";

import { useState } from "react";
import Link from "next/link";
import {
  isInteractionName,
  isPropertyKey,
  isPropertyValue,
} from "@tidemeter/tracker/interactions";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@tidemeter/ui";

interface Props {
  publicId: string;
  origin: string;
  isDemo: boolean;
}

const fieldClass =
  "mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2 font-normal shadow-sm dark:border-gray-700 dark:bg-gray-800";

export function TrackingCode({ publicId, origin, isDemo }: Props) {
  const [outbound, setOutbound] = useState(false);
  const outboundOption = outbound ? ' data-track-outbound="true"' : "";
  const script = `<script defer data-website-id="${publicId}"${outboundOption} src="${origin}/t.js"></script>`;

  return (
    <Card id="tracking-code" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Tracking Code</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-gray-600 dark:text-gray-300">
        <p>
          {isDemo ? (
            "Example only. The demo uses sample data and does not collect visits."
          ) : (
            <>
              Add this script to your site’s <code>&lt;head&gt;</code> or
              replace the existing TideMeter script.
            </>
          )}
        </p>
        <label className="flex items-center gap-2 font-medium">
          <input
            type="checkbox"
            checked={outbound}
            onChange={(e) => setOutbound(e.target.checked)}
          />
          Include outbound link clicks in this script
        </label>
        {outbound && (
          <p>
            Links with a custom click name record only that event. To report
            destination hostnames, the site owner can add{" "}
            <code>destination_domain</code> to Allowed event properties under
            Collection privacy. Then open{" "}
            <Link
              className="underline"
              href={`/${publicId}?view=goals&type=event&value=outbound_click`}
            >
              outbound_click in Goals
            </Link>{" "}
            and check Event properties.
          </p>
        )}
        <Snippet key={script} label="script" code={script} disabled={isDemo} />
        {!isDemo && (
          <p>
            Private and local visits are excluded by default. TideMeter stores
            event names and only the properties you allow.
          </p>
        )}

        <EventAttributes isDemo={isDemo} />
      </CardContent>
    </Card>
  );
}

type Interaction = "click" | "view";
type Property = { key: string; value: string };

function buildAttributes(
  action: Interaction,
  name: string,
  properties: Property[],
  percent: number,
  milliseconds: number,
) {
  if (!isInteractionName(name)) {
    return {
      invalidName: true,
      error:
        "Start with a letter. Use English letters, numbers, underscores, dots or hyphens. The names pageview, identify and outbound_click are reserved.",
    };
  }
  const attributes = [`data-tm-${action}="${name}"`];
  if (action === "view") {
    if (percent !== 1) attributes.push(`data-tm-view-percent="${percent}"`);
    if (milliseconds) attributes.push(`data-tm-view-ms="${milliseconds}"`);
  }

  const keys = new Set<string>();
  for (const property of properties) {
    const key = property.key.trim();
    if (!key && !property.value) continue;
    if (!isPropertyKey(key)) {
      return {
        error:
          "Start each property key with a lowercase letter. Use lowercase letters, digits, underscores or hyphens.",
      };
    }
    if (keys.has(key)) return { error: `Use the key “${key}” only once.` };
    if (!isPropertyValue(property.value)) {
      return { error: `Enter a value for “${key}”.` };
    }
    keys.add(key);
    const value = property.value
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    attributes.push(`data-tm-prop-${key}="${value}"`);
  }
  return { code: attributes.join("\n") };
}

function EventAttributes({ isDemo }: { isDemo: boolean }) {
  const [action, setAction] = useState<Interaction>("click");
  const [names, setNames] = useState({
    click: "signup_click",
    view: "pricing_view",
  });
  const [percent, setPercent] = useState(1);
  const [milliseconds, setMilliseconds] = useState(0);
  const [properties, setProperties] = useState<Record<Interaction, Property[]>>(
    { click: [], view: [] },
  );
  const rows = properties[action];
  const name = names[action].trim();
  const { code, error, invalidName } = buildAttributes(
    action,
    name,
    rows,
    percent,
    milliseconds,
  );

  function setRows(next: Property[]) {
    setProperties({ ...properties, [action]: next });
  }

  function editRow(index: number, patch: Partial<Property>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  return (
    <>
      <h3 className="border-t border-gray-200 pt-4 font-medium dark:border-gray-800">
        Click and visibility events
      </h3>
      <div className="grid gap-3 font-medium sm:grid-cols-2">
        <label>
          Interaction
          <select
            className={fieldClass}
            value={action}
            onChange={(e) =>
              setAction(e.target.value === "click" ? "click" : "view")
            }
          >
            <option value="click">Click</option>
            <option value="view">Visibility</option>
          </select>
        </label>
        <label>
          Event name
          <input
            className={fieldClass}
            value={names[action]}
            onChange={(e) => setNames({ ...names, [action]: e.target.value })}
            maxLength={255}
            spellCheck={false}
            aria-invalid={invalidName}
            aria-describedby={invalidName ? "event-attribute-error" : undefined}
          />
        </label>
      </div>
      <details className="space-y-3">
        <summary className="cursor-pointer font-medium">
          Advanced options
        </summary>
        {action === "view" && (
          <div className="grid gap-3 font-medium sm:grid-cols-2">
            <label>
              Minimum visible ({percent}%)
              <input
                type="range"
                className="mt-1 block h-10 w-full"
                min={1}
                max={100}
                value={percent}
                aria-valuetext={`${percent}%`}
                onChange={(e) => setPercent(e.target.valueAsNumber)}
              />
            </label>
            <label>
              Minimum time in view
              <select
                className={fieldClass}
                value={milliseconds}
                onChange={(e) => setMilliseconds(Number(e.target.value))}
              >
                <option value="0">Immediately</option>
                <option value="500">0.5 seconds</option>
                <option value="1000">1 second</option>
                <option value="2000">2 seconds</option>
                <option value="3000">3 seconds</option>
                <option value="5000">5 seconds</option>
              </select>
            </label>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">Event properties</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={rows.length >= 32}
            onClick={() => setRows([...rows, { key: "", value: "" }])}
          >
            Add property
          </Button>
        </div>
        {rows.map((row, index) => (
          <div className="flex items-end gap-2" key={index}>
            <label className="min-w-0 flex-1">
              Key
              <input
                className={fieldClass}
                value={row.key}
                aria-label={`Property ${index + 1} key`}
                maxLength={64}
                spellCheck={false}
                placeholder="plan"
                onChange={(e) => editRow(index, { key: e.target.value })}
              />
            </label>
            <label className="min-w-0 flex-1">
              Value
              <input
                className={fieldClass}
                value={row.value}
                aria-label={`Property ${index + 1} value`}
                maxLength={1024}
                placeholder="pro"
                onChange={(e) => editRow(index, { value: e.target.value })}
              />
            </label>
            <Button
              type="button"
              variant="ghost"
              aria-label={`Remove property ${index + 1}`}
              onClick={() => setRows(rows.filter((_, i) => i !== index))}
            >
              Remove
            </Button>
          </div>
        ))}
        <p>
          Keep personal data out of event properties. TideMeter stores values
          only for keys listed in Allowed event properties.
        </p>
      </details>
      {code ? (
        <>
          <p>
            {action === "click"
              ? "Paste into the opening tag of a button or link. Track confirmed signups separately from clicks."
              : `Paste into the section’s opening tag. A view counts once per page when at least ${percent}% of the section stays on screen${milliseconds ? ` for ${milliseconds} ms` : ""}.`}
          </p>
          <Snippet
            key={code}
            label={code.includes("\n") ? "attributes" : "attribute"}
            code={code}
            disabled={isDemo}
          />
        </>
      ) : (
        <p
          id="event-attribute-error"
          role="alert"
          className="text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}
    </>
  );
}

function Snippet({
  label,
  code,
  disabled,
}: {
  label: string;
  code: string;
  disabled: boolean;
}) {
  const [feedback, setFeedback] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("Copied!");
    } catch {
      setFeedback("Copy manually");
    }
    setTimeout(() => setFeedback(""), 2000);
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-gray-900 p-3 text-gray-100 sm:flex-row sm:items-center">
      <code className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere select-all">
        {code}
      </code>
      <Button
        className="self-end sm:self-auto"
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={copy}
        aria-live="polite"
      >
        {feedback || `Copy ${label}`}
      </Button>
    </div>
  );
}
