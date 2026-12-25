"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Button,
  Spinner,
} from "@tidemeter/ui";
import {
  WebsitePrivacyFields,
  type PrivacySettings,
} from "./website-privacy-fields";

interface WebsiteSettingsProps {
  /** Public tracking id, used in the snippet, dashboard URLs and the
   *  publicId-keyed dashboard API (so the numeric id never reaches the browser). */
  publicId: string;
  isReadOnly: boolean;
  isDemo: boolean;
}

interface WebsiteData extends Partial<PrivacySettings> {
  defaultEventProperties?: string;
  canDeleteHistory: boolean;
  currentIp?: string | null;
  name: string;
  domain: string;
  shareId?: string | null;
}

// Keep the public preview independent of the site's private settings.
const demoSettings = {
  name: "Demo Website",
  domain: "demo.example.com",
  privacy: {
    excludedQueryParams: "invite, preview",
    urlMasks: "/orders/:id\n/teams/:team/projects/:id",
    allowedEventProperties: "plan, button, amount",
    excludedIps: "192.0.2.42\n198.51.100.0/24",
  },
  currentIp: "203.0.113.7",
  shareId: "example",
  deleteBefore: "2025-01-01",
};

export function WebsiteSettings({
  publicId,
  isReadOnly: readOnly,
  isDemo,
}: WebsiteSettingsProps) {
  const router = useRouter();
  const isReadOnly = isDemo || readOnly;
  const preview = isDemo ? demoSettings : undefined;
  const [copied, setCopied] = useState(false);
  const [name, setName] = useState(preview?.name ?? "");
  const [domain, setDomain] = useState(preview?.domain ?? "");
  const [privacy, setPrivacy] = useState<PrivacySettings | undefined>(
    preview?.privacy,
  );
  const savedSettings = useRef<Record<string, string | null>>({});
  const [defaultProperties, setDefaultProperties] = useState("");
  const [currentIp, setCurrentIp] = useState(preview?.currentIp ?? null);
  const [loading, setLoading] = useState(!isDemo);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [canDeleteHistory, setCanDeleteHistory] = useState(false);
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [fetchError, setFetchError] = useState("");
  const [shareId, setShareId] = useState(preview?.shareId ?? null);
  const [togglingShare, setTogglingShare] = useState(false);

  useEffect(() => {
    if (isDemo) return;

    async function load() {
      try {
        const res = await fetch(`/api/dashboard/websites/${publicId}`, {
          credentials: "include",
        });
        if (!res.ok) throw new Error(`Failed to load website (${res.status})`);
        const data: WebsiteData = await res.json();
        setName(data.name);
        setDomain(data.domain);
        const initialPrivacy =
          data.excludedIps === undefined
            ? undefined
            : {
                excludedIps: data.excludedIps,
                excludedQueryParams: data.excludedQueryParams ?? "",
                urlMasks: data.urlMasks ?? "",
                allowedEventProperties: data.allowedEventProperties ?? null,
              };
        setPrivacy(initialPrivacy);
        savedSettings.current = {
          name: data.name,
          domain: data.domain,
          ...initialPrivacy,
        };
        setDefaultProperties(data.defaultEventProperties ?? "");
        setCurrentIp(data.currentIp ?? null);
        setShareId(data.shareId ?? null);
        setCanDeleteHistory(data.canDeleteHistory === true);
      } catch (err) {
        setFetchError(
          err instanceof Error ? err.message : "Failed to load website.",
        );
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [isDemo, publicId]);

  // The public tracking id goes into the snippet and dashboard URLs and keys
  // the publicId-based dashboard API.
  const origin = isDemo
    ? "https://analytics.example.com"
    : typeof window !== "undefined"
      ? window.location.origin
      : "";
  const trackingSnippet = `<script defer data-website-id="${publicId}" src="${origin}/t.js"></script>`;
  const shareUrl = shareId ? `${origin}/share/${shareId}` : null;
  const canDelete = canDeleteHistory && !isReadOnly;

  function handleCopy() {
    navigator.clipboard.writeText(trackingSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) return;
    setMessage(null);
    // Leave unrelated edits made in another tab untouched.
    const current = { name: name.trim(), domain: domain.trim(), ...privacy };
    const changes = Object.entries(current).filter(
      ([key, value]) => value !== savedSettings.current[key],
    );
    if (!changes.length) return;

    setSaving(true);
    try {
      const res = await fetch(`/api/dashboard/websites/${publicId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(changes)),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          body?.error ??
            body?.errors?.[0]?.message ??
            `Failed to save (${res.status})`,
        );
      }
      savedSettings.current = current;
      setMessage({ type: "success", text: "Settings saved successfully." });
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to save.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!canDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/dashboard/websites/${publicId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(`Failed to delete (${res.status})`);
      router.push("/");
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete.",
      });
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  if (fetchError) {
    return (
      <Card className="flex flex-col items-center justify-center py-16">
        <p className="text-sm text-red-600 dark:text-red-400">{fetchError}</p>
        <Link href="/">
          <Button className="mt-4" variant="secondary">
            Back to Dashboard
          </Button>
        </Link>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link
          href={`/${publicId}`}
          className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-800 dark:hover:text-gray-300"
        >
          <svg
            className="h-5 w-5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18"
            />
          </svg>
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            Website Settings
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {isDemo
              ? "Read-only demo. Privacy rules, IP addresses and the sharing link are examples."
              : isReadOnly
                ? "Website settings are read-only."
                : "Configure tracking for this website"}
          </p>
        </div>
      </div>

      {message && (
        <div
          className={`rounded-lg px-4 py-3 text-sm ${
            message.type === "success"
              ? "bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-400"
              : "bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400"
          }`}
        >
          {message.text}
        </div>
      )}

      {/* General info */}
      <Card>
        <CardHeader>
          <CardTitle>General</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSave}>
            <div>
              <label
                htmlFor="site-name"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                Website Name
              </label>
              <input
                id="site-name"
                disabled={isReadOnly}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2 text-sm shadow-sm focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
            </div>
            <div>
              <label
                htmlFor="site-domain"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                Domain
              </label>
              <input
                id="site-domain"
                disabled={isReadOnly}
                type="text"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2 text-sm shadow-sm focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                placeholder="example.com"
              />
            </div>
            {privacy && (isDemo || !isReadOnly) && (
              <WebsitePrivacyFields
                privacy={privacy}
                onChange={setPrivacy}
                defaultProperties={defaultProperties}
                currentIp={currentIp}
                disabled={isReadOnly || saving}
              />
            )}
            <div className="flex justify-end">
              <Button type="submit" disabled={isReadOnly || saving}>
                {saving ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Tracking code */}
      <Card>
        <CardHeader>
          <CardTitle>Tracking Code</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">
            {isDemo ? (
              "Example only. The demo uses sample data and does not collect visits."
            ) : (
              <>
                Add this snippet to the{" "}
                <code className="rounded bg-gray-100 px-1 py-0.5 text-xs dark:bg-gray-800">
                  &lt;head&gt;
                </code>{" "}
                section of your website:
              </>
            )}
          </p>
          <div className="relative">
            <pre className="overflow-x-auto rounded-lg bg-gray-900 p-4 text-sm text-gray-100">
              <code>{trackingSnippet}</code>
            </pre>
            <Button
              variant="secondary"
              size="sm"
              className="absolute right-2 top-2"
              disabled={isDemo}
              onClick={handleCopy}
            >
              {copied ? "Copied!" : "Copy"}
            </Button>
          </div>
          {!isDemo && (
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
              By default, private and local visits are excluded. Event names are
              tracked, and only allowed custom properties are stored.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Public sharing */}
      <Card>
        <CardHeader>
          <CardTitle>Public Sharing</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">
            Share a read-only view of your analytics with anyone.
          </p>
          {shareUrl ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  aria-label="Public dashboard link"
                  readOnly
                  value={shareUrl}
                  className="block w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isDemo}
                  onClick={() => navigator.clipboard.writeText(shareUrl)}
                >
                  Copy
                </Button>
              </div>
              <Button
                variant="secondary"
                disabled={isReadOnly || togglingShare}
                onClick={async () => {
                  setTogglingShare(true);
                  try {
                    const res = await fetch(
                      `/api/dashboard/websites/${publicId}`,
                      {
                        method: "PATCH",
                        credentials: "include",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ shareId: null }),
                      },
                    );
                    if (res.ok) setShareId(null);
                  } finally {
                    setTogglingShare(false);
                  }
                }}
              >
                {togglingShare ? "Disabling…" : "Disable Sharing"}
              </Button>
            </div>
          ) : (
            <Button
              disabled={isReadOnly || togglingShare}
              onClick={async () => {
                setTogglingShare(true);
                try {
                  // Public share links are unguessable bearer tokens: anyone
                  // with the link can read the dashboard. Use 24 random bytes
                  // (192 bits) encoded as a 32-char URL-safe string — far more
                  // entropy than the non-secret publicId tracking id.
                  const bytes = new Uint8Array(24);
                  crypto.getRandomValues(bytes);
                  const newShareId = btoa(String.fromCharCode(...bytes))
                    .replace(/\+/g, "-")
                    .replace(/\//g, "_")
                    .replace(/=+$/, "");
                  const res = await fetch(
                    `/api/dashboard/websites/${publicId}`,
                    {
                      method: "PATCH",
                      credentials: "include",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ shareId: newShareId }),
                    },
                  );
                  if (res.ok) setShareId(newShareId);
                } finally {
                  setTogglingShare(false);
                }
              }}
            >
              {togglingShare ? "Enabling…" : "Enable Public Link"}
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Danger zone */}
      <Card className="border-red-200 dark:border-red-900/50">
        <CardHeader>
          <CardTitle className="text-red-600 dark:text-red-400">
            Danger Zone
          </CardTitle>
        </CardHeader>
        <CardContent>
          {(isDemo || canDelete) && (
            <DeleteHistory publicId={publicId} isDemo={isDemo} />
          )}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                Delete Website
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Permanently delete this website, its funnels and its API keys.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {confirmDelete && (
                <Button
                  variant="secondary"
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                >
                  Cancel
                </Button>
              )}
              <Button
                variant="danger"
                onClick={handleDelete}
                disabled={!canDelete || deleting}
              >
                {deleting
                  ? "Deleting…"
                  : confirmDelete
                    ? "Confirm Delete"
                    : "Delete"}
              </Button>
            </div>
          </div>
          {confirmDelete && !deleting && (
            <p
              role="alert"
              className="mt-3 text-sm text-red-600 dark:text-red-400"
            >
              This action cannot be undone. Analytics will remain in the
              database. To remove older records, use{" "}
              <strong>Delete history</strong> before deleting this website.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function DeleteHistory({
  publicId,
  isDemo,
}: {
  publicId: string;
  isDemo: boolean;
}) {
  const [before, setBefore] = useState(isDemo ? demoSettings.deleteBefore : "");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");

  async function remove() {
    if (isDemo) return;
    if (
      !window.confirm(
        `Permanently delete this site's events, sessions and identity links before ${before} at 00:00 UTC? This cannot be undone.`,
      )
    )
      return;
    setPending(true);
    setStatus("");
    try {
      const response = await fetch(
        `/api/dashboard/websites/${publicId}/history`,
        {
          method: "DELETE",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ before, confirm: true }),
        },
      );
      if (!response.ok) throw new Error();
      setStatus(`Deleted analytics before ${before} UTC.`);
      setBefore("");
    } catch {
      setStatus(
        "Could not finish deleting history. Check permissions and retry.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mb-5 space-y-2 border-b border-gray-200 pb-5 text-sm dark:border-gray-800">
      <label htmlFor="delete-before" className="font-medium">
        Delete analytics before
      </label>
      <p className="text-gray-500 dark:text-gray-400">
        Permanently remove this website’s events, sessions and identity links.
        The selected UTC day and later data stay intact.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          id="delete-before"
          type="date"
          min="1970-01-01"
          max={new Date().toISOString().slice(0, 10)}
          value={before}
          onChange={(e) => setBefore(e.target.value)}
          disabled={isDemo || pending}
          className="rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-700 dark:bg-gray-800"
        />
        <Button
          type="button"
          variant="danger"
          onClick={remove}
          disabled={isDemo || !before || pending}
        >
          {pending ? "Deleting…" : "Delete history"}
        </Button>
      </div>
      <p role="status">{status}</p>
    </div>
  );
}
