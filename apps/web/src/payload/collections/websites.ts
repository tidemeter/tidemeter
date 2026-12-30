import { APIError, type CollectionConfig } from "payload";
import { randomBytes } from "crypto";
import { chartNotesSchema } from "@/lib/chart-notes";
import { goalSchema } from "@/lib/goal";
import { savedSegmentsSchema } from "@/lib/segments";
import { databaseText } from "@/lib/validation";
import {
  getWebsitePermissions,
  websiteAccessFilter,
} from "@/lib/website-access";
import { invalidateWebsiteCache } from "@/lib/website-cache";

/**
 * Generate a stable, non-sequential public identifier for the tracking
 * snippet. Using a random id (instead of the Postgres serial row id) avoids
 * leaking how many websites exist or their creation order.
 */
export function generatePublicId(): string {
  // 12 random bytes -> 16 URL-safe chars ([A-Za-z0-9_-]), ~96 bits of entropy.
  return randomBytes(12).toString("base64url");
}

type WebsiteBeforeChangeArgs = {
  req: { user?: { id: string | number } | null };
  operation: "create" | "update";
  data: Record<string, unknown>;
  originalDoc?: { publicId?: string | null } | null;
};

/**
 * Extract the scalar id from a Payload relationship value
 * (can be a number, string, or populated object with `.id`).
 */
function getRelationId(val: unknown): string | null {
  if (val == null) return null;
  if (typeof val === "object") return String((val as { id: unknown }).id);
  return String(val);
}

/**
 * Validate that the user is authorized to change the `team` field.
 * Called from the `beforeChange` hook (not from `applyWebsiteBeforeChange`)
 * so it has access to the Payload client.
 *
 * Rules:
 * - Global admin: unrestricted.
 * - Personal → team: actor must be owner/admin of the destination team.
 * - Team A → Team B: actor must be owner of A AND owner/admin of B.
 * - Team → null (clear): actor must be owner of the current team.
 */
async function validateTeamChange(
  req: { user?: { id: string | number; roles?: string[] } | null },
  payload: {
    find: (args: {
      collection: string;
      where: unknown;
      limit: number;
      depth: number;
    }) => Promise<{ totalDocs: number }>;
  },
  dataTeam: unknown,
  originalTeam: unknown,
): Promise<void> {
  const currentTeamId = getRelationId(originalTeam);
  const nextTeamId = getRelationId(dataTeam);

  // No change.
  if (currentTeamId === nextTeamId) return;

  const roles = (req.user as { roles?: string[] } | undefined)?.roles ?? [];
  if (roles.includes("admin")) return; // Global admin: unrestricted.
  if (!req.user) throw new Error("Unauthorized");

  // Personal → team: require owner/admin of destination.
  if (!currentTeamId) {
    if (nextTeamId) {
      const result = await payload.find({
        collection: "team-members",
        where: {
          and: [
            { team: { equals: nextTeamId } },
            { user: { equals: req.user.id } },
            { role: { in: ["owner", "admin"] } },
          ],
        },
        limit: 1,
        depth: 0,
      });
      if (result.totalDocs === 0) {
        throw new Error(
          "You must be an owner or admin of the destination team.",
        );
      }
    }
    return;
  }

  // Team → anything: require owner of current team.
  {
    const result = await payload.find({
      collection: "team-members",
      where: {
        and: [
          { team: { equals: currentTeamId } },
          { user: { equals: req.user.id } },
          { role: { equals: "owner" } },
        ],
      },
      limit: 1,
      depth: 0,
    });
    if (result.totalDocs === 0) {
      throw new Error(
        "Only an owner of the current team can transfer a website.",
      );
    }
  }

  // Team → team: also require owner/admin of destination.
  if (nextTeamId) {
    const result = await payload.find({
      collection: "team-members",
      where: {
        and: [
          { team: { equals: nextTeamId } },
          { user: { equals: req.user.id } },
          { role: { in: ["owner", "admin"] } },
        ],
      },
      limit: 1,
      depth: 0,
    });
    if (result.totalDocs === 0) {
      throw new Error("You must be an owner or admin of the destination team.");
    }
  }
}

/**
 * `beforeChange` logic for the Websites collection, extracted for testing.
 *
 * - On create: set `createdBy` from the request user and always generate the
 *   `publicId` server-side. Any client-supplied value is ignored so callers
 *   cannot choose malformed, short, or all-numeric ids that could collide with
 *   a legacy numeric route.
 * - On update: the `publicId` is immutable. Any client-supplied value (e.g. a
 *   REST PATCH) is ignored and the stored id is preserved; a legacy row that
 *   never received one is backfilled.
 *
 * NOTE: Team transfer validation is handled by `validateTeamChange` in the
 * hook below (not here), so this function stays sync and testable.
 */
export function applyWebsiteBeforeChange({
  req,
  operation,
  data,
  originalDoc,
}: WebsiteBeforeChangeArgs): Record<string, unknown> {
  if (operation === "create") {
    if (req.user) {
      data.createdBy = req.user.id;
    }
    data.publicId = generatePublicId();
  } else {
    data.publicId = originalDoc?.publicId ?? generatePublicId();
  }
  return data;
}

export const Websites: CollectionConfig = {
  slug: "websites",
  admin: {
    useAsTitle: "name",
    defaultColumns: ["name", "domain", "isActive", "createdAt"],
  },
  fields: [
    {
      name: "name",
      type: "text",
      required: true,
      label: "Website Name",
    },
    {
      name: "domain",
      type: "text",
      required: true,
      label: "Domain",
      admin: { description: "e.g. example.com" },
    },
    // Only the collector and the owner-authorized settings API need these.
    ...[
      "excludedIps",
      "excludedQueryParams",
      "urlMasks",
      "allowedEventProperties",
    ].map((name) => ({
      name,
      type: "textarea" as const,
      hidden: true,
      access: {
        create: () => false,
        read: () => false,
        update: () => false,
      },
    })),
    {
      name: "primaryGoal",
      type: "json",
      admin: {
        description: "Default conversion goal on the website dashboard.",
      },
      jsonSchema: {
        uri: "tidemeter://primaryGoal",
        fileMatch: ["tidemeter://primaryGoal"],
        schema: {
          type: ["object", "null"],
          properties: {
            type: { enum: ["event", "page"] },
            value: { type: "string" },
          },
          required: ["type", "value"],
          additionalProperties: false,
        },
      },
      validate: (value) =>
        value == null ||
        goalSchema.safeParse(value).success ||
        "Choose a custom event or a success page path.",
    },
    {
      name: "savedSegments",
      type: "json",
      admin: {
        description: "Named dashboard filters shared by this website's team.",
      },
      jsonSchema: {
        uri: "tidemeter://savedSegments",
        fileMatch: ["tidemeter://savedSegments"],
        schema: {
          type: ["array", "null"],
          items: {
            type: "object",
            required: ["name", "filters"],
            additionalProperties: false,
            properties: {
              name: { type: "string" },
              filters: {
                type: "array",
                items: {
                  type: "object",
                  required: ["property", "operator", "value"],
                  additionalProperties: false,
                  properties: {
                    property: { type: "string" },
                    operator: { enum: ["eq", "neq", "contains"] },
                    value: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
      validate: (value) =>
        value == null ||
        savedSegmentsSchema.safeParse(value).success ||
        "Use unique segment names and valid dashboard filters.",
    },
    {
      name: "chartNotes",
      type: "json",
      admin: { description: "Dated notes on the website's traffic chart." },
      jsonSchema: {
        uri: "tidemeter://chartNotes",
        fileMatch: ["tidemeter://chartNotes"],
        schema: {
          type: ["array", "null"],
          items: {
            type: "object",
            required: ["date", "text"],
            additionalProperties: false,
            properties: {
              date: { type: "string" },
              text: { type: "string" },
            },
          },
        },
      },
    },
    {
      name: "timezone",
      type: "text",
      defaultValue: "UTC",
      label: "Timezone",
      admin: { description: "IANA timezone (e.g. America/New_York)" },
    },
    {
      name: "isActive",
      type: "checkbox",
      defaultValue: true,
      label: "Active",
      admin: { description: "Enable or disable tracking for this website" },
    },
    {
      name: "publicId",
      type: "text",
      required: true,
      unique: true,
      index: true,
      label: "Public Tracking ID",
      // Defense in depth: even though the value is always generated in
      // beforeChange, reject anything that is not a 16-char Base64URL string.
      validate: (value: string | string[] | null | undefined) => {
        if (typeof value !== "string" || !/^[A-Za-z0-9_-]{16}$/.test(value)) {
          return "Public ID must be a 16-character Base64URL value";
        }
        return true;
      },
      admin: {
        readOnly: true,
        description:
          "Stable public identifier used in the tracking snippet (data-website-id).",
      },
    },
    {
      name: "shareId",
      type: "text",
      unique: true,
      label: "Public Share ID",
      access: {
        // The link grants access without signing in. Keep it out of viewer responses.
        read: async ({ req, doc }) => {
          if (!doc?.shareId || doc.team === undefined) return false;
          const permissions = await getWebsitePermissions(
            req.payload,
            req.user,
            doc,
          );
          return permissions?.canEdit === true;
        },
      },
      admin: {
        description: "Set to make dashboard publicly accessible via share link",
      },
    },
    {
      name: "createdBy",
      type: "relationship",
      relationTo: "users",
      required: true,
      admin: { readOnly: true },
    },
    {
      name: "team",
      type: "relationship",
      relationTo: "teams",
      label: "Team",
      admin: {
        description:
          "Optional team that owns this website. Once set, the team—not the " +
          "creator—controls access to this website.",
      },
      // Protect the team field: only global admins or team owners can change it.
      // This prevents a team admin or viewer from transferring the website to
      // another team or clearing the team assignment.
      access: {
        update: async ({ req, doc }) => {
          const roles = req.user?.roles;
          if (Array.isArray(roles) && roles.includes("admin")) return true;
          if (!req.user || !doc) return false;

          // Normalize the team value (can be a scalar ID or populated object).
          const currentTeamId = getRelationId(doc.team);

          // If the website has no team yet, the creator can assign it.
          if (!currentTeamId) {
            return String(doc.createdBy) === String(req.user.id);
          }

          // Team-owned website: only a team owner can change the team field.
          const memberships = await req.payload.find({
            collection: "team-members",
            where: {
              and: [
                { team: { equals: currentTeamId } },
                { user: { equals: req.user.id } },
                { role: { equals: "owner" } },
              ],
            },
            limit: 1,
            depth: 0,
          });
          return memberships.totalDocs > 0;
        },
      },
    },
  ],
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (typeof data?.name === "string") data.name = data.name.trim();
        if (typeof data?.domain === "string") {
          data.domain = data.domain.trim().toLowerCase();
        }
        if (data?.chartNotes != null) {
          const notes = chartNotesSchema.safeParse(data.chartNotes);
          if (!notes.success)
            throw new APIError(notes.error.issues[0].message, 400);
          data.chartNotes = notes.data;
        }
        return data;
      },
    ],
    beforeChange: [
      async ({ req, operation, data, originalDoc }) => {
        // Direct Payload writes do not pass through the dashboard's validation.
        for (const value of Object.values(data)) {
          if (
            typeof value === "string" &&
            !databaseText.safeParse(value).success
          ) {
            throw new APIError(
              "Website text contains invalid characters.",
              400,
            );
          }
        }

        // Sync logic: createdBy, publicId.
        const result = applyWebsiteBeforeChange({
          req,
          operation,
          data,
          originalDoc,
        });

        // Async logic: validate team transfers only when the caller
        // actually submitted the `team` field. Payload omits unchanged
        // fields from `data`, so `data.team === undefined` means "no
        // change to team" — not "clear the team".
        if (
          operation === "update" &&
          Object.prototype.hasOwnProperty.call(data, "team")
        ) {
          await validateTeamChange(
            req,
            req.payload as {
              find: (args: {
                collection: string;
                where: unknown;
                limit: number;
                depth: number;
              }) => Promise<{ totalDocs: number }>;
            },
            data.team,
            originalDoc?.team,
          );
        }
        return result;
      },
    ],
    beforeDelete: [
      async ({ id, req }) => {
        // Payload has checked website deletion rights. Remove required references
        // in the same transaction, including records created by other team members.
        const where = { website: { equals: id } };
        await req.payload.db.deleteMany({ collection: "funnels", where, req });
        await req.payload.db.deleteMany({ collection: "api-keys", where, req });
        await req.payload.db.deleteMany({
          collection: "report-subscriptions",
          where,
          req,
        });
      },
    ],
    // Drop the collect endpoint's resolution cache so domain/active changes
    // take effect without waiting for the 5-minute TTL. Note: the cache is
    // per-process, so in a multi-replica deployment this only clears the
    // replica that handled the write (see lib/website-cache.ts).
    afterChange: [() => invalidateWebsiteCache()],
    afterDelete: [() => invalidateWebsiteCache()],
  },
  access: {
    create: async ({ req, data }) => {
      if (!req.user) return false;
      const roles = req.user.roles;
      if (Array.isArray(roles) && roles.includes("admin")) return true;

      // If creating a personal website (no team), any authenticated user can.
      if (!data?.team) return true;

      // If creating a team-owned website, verify the user is an owner or admin
      // of that team. A viewer or non-member cannot create sites in a team.
      const memberships = await req.payload.find({
        collection: "team-members",
        where: {
          and: [
            { team: { equals: data.team } },
            { user: { equals: req.user.id } },
            { role: { in: ["owner", "admin"] } },
          ],
        },
        limit: 1,
        depth: 0,
      });
      return memberships.totalDocs > 0;
    },
    read: ({ req }) => websiteAccessFilter(req, "read"),
    update: ({ req }) => websiteAccessFilter(req, "write"),
    delete: ({ req }) => websiteAccessFilter(req, "owner"),
  },
};
