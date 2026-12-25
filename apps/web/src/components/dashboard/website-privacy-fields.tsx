import { Button } from "@tidemeter/ui";

export interface PrivacySettings {
  excludedIps: string;
  excludedQueryParams: string;
  urlMasks: string;
  allowedEventProperties: string | null;
}

const privacyFields = [
  {
    key: "excludedQueryParams",
    label: "Excluded query parameters",
    example: "invite, preview",
    help: "Adds to built-in and server exclusions. Use * to remove every parameter, including campaign tags.",
  },
  {
    key: "urlMasks",
    label: "URL masks",
    example: "/orders/:id, /teams/:team/projects/:id",
    help: "Hide matching path segments on pages and referrers. For example, /orders/:id hides the number in /orders/123.",
  },
  {
    key: "allowedEventProperties",
    label: "Allowed event properties",
    example: "plan, button, amount",
    help: "Keep only these exact, case-sensitive keys. Clear the list to drop all properties. Event names still count.",
  },
] as const;

interface Props {
  privacy: PrivacySettings;
  onChange: (value: PrivacySettings) => void;
  defaultProperties: string;
  currentIp: string | null;
  disabled: boolean;
}

export function WebsitePrivacyFields({
  privacy,
  onChange,
  defaultProperties,
  currentIp,
  disabled,
}: Props) {
  const { excludedIps } = privacy;
  return (
    <fieldset
      disabled={disabled}
      className="space-y-4 border-t border-gray-200 pt-4 dark:border-gray-800"
    >
      <div>
        <h3 className="font-medium">Collection privacy</h3>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          The server filters incoming events before storing them. Keep secrets
          out of URLs and event data. Separate entries with commas or new lines.
        </p>
      </div>
      {privacyFields.map(({ key, label, help, example }) => (
        <div key={key} className="space-y-1">
          <label className="block text-sm font-medium" htmlFor={key}>
            {label}
          </label>
          <textarea
            id={key}
            rows={2}
            spellCheck={false}
            maxLength={4096}
            value={privacy[key] ?? defaultProperties}
            onChange={(e) => onChange({ ...privacy, [key]: e.target.value })}
            placeholder={example}
            aria-describedby={key + "-help"}
            className="block w-full rounded-lg border border-gray-200 px-3 py-2 font-mono text-sm shadow-sm dark:border-gray-700 dark:bg-gray-800"
          />
          <p
            id={key + "-help"}
            className="text-sm text-gray-500 dark:text-gray-400"
          >
            {help}
          </p>
        </div>
      ))}
      {privacy.allowedEventProperties === null ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Using the server default for event properties
          {defaultProperties ? "." : " (none)."}
        </p>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onChange({ ...privacy, allowedEventProperties: null })}
        >
          Use server default for event properties
        </Button>
      )}

      <div className="space-y-2 border-t border-gray-200 pt-4 dark:border-gray-800">
        <label htmlFor="excluded-ips" className="block text-sm font-medium">
          Excluded IP addresses
        </label>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          This list stays on the server. Everyone sharing an address will be
          excluded. Enter one IPv4, IPv6 or CIDR range per line.
        </p>
        <textarea
          id="excluded-ips"
          rows={3}
          maxLength={4096}
          spellCheck={false}
          value={excludedIps}
          onChange={(e) =>
            onChange({ ...privacy, excludedIps: e.target.value })
          }
          placeholder={"203.0.113.42\n192.0.2.0/24"}
          className="block w-full rounded-lg border border-gray-200 px-3 py-2 font-mono text-sm shadow-sm dark:border-gray-700 dark:bg-gray-800"
        />
        {currentIp ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={excludedIps.split(/[,\s]+/).includes(currentIp)}
              onClick={() =>
                onChange({
                  ...privacy,
                  excludedIps: [excludedIps.trim(), currentIp]
                    .filter(Boolean)
                    .join("\n"),
                })
              }
            >
              Add my IP
            </Button>
            <code className="break-all">{currentIp}</code>
          </div>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            TideMeter couldn’t detect your IP. Enter it manually above.
          </p>
        )}
      </div>
    </fieldset>
  );
}
