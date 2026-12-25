import type { Payload, PayloadRequest, Where } from "payload";
import type { Website } from "@/payload-types";

function relationId(value: number | { id: number }) {
  return typeof value === "object" ? value.id : value;
}

/** Scope a Payload query to accessible websites, directly or through a funnel. */
export async function websiteAccessFilter(
  req: PayloadRequest,
  access: "read" | "write" | "owner",
  prefix: "" | "website." = "",
): Promise<boolean | Where> {
  if (!req.user) return false;
  if (req.user.roles?.includes("admin")) return true;

  const where: Where = { user: { equals: req.user.id } };
  if (access === "write") where.role = { in: ["owner", "admin"] };
  if (access === "owner") where.role = { equals: "owner" };

  const memberships = await req.payload.find({
    collection: "team-members",
    where,
    select: { team: true },
    pagination: false,
    depth: 0,
    req,
  });
  const teamIds = memberships.docs.map((member) => relationId(member.team));
  const personal: Where = {
    [prefix + "team"]: { equals: null },
    [prefix + "createdBy"]: { equals: req.user.id },
  };
  if (!teamIds.length) return personal;
  return { or: [personal, { [prefix + "team"]: { in: teamIds } }] };
}

/** A missing membership grants no access, even if the user created the team site. */
export async function getWebsitePermissions(
  payload: Pick<Payload, "find">,
  user: { id: string | number; roles?: string[] } | null | undefined,
  website: Pick<Website, "createdBy" | "team">,
) {
  if (!user) return null;
  if (user.roles?.includes("admin")) return { canEdit: true, isOwner: true };

  if (!website.team) {
    return String(relationId(website.createdBy)) === String(user.id)
      ? { canEdit: true, isOwner: true }
      : null;
  }

  const memberships = await payload.find({
    collection: "team-members",
    where: {
      and: [
        { team: { equals: relationId(website.team) } },
        { user: { equals: user.id } },
      ],
    },
    select: { role: true },
    limit: 1,
    depth: 0,
  });
  const role = memberships.docs[0]?.role;
  if (!role) return null;
  return {
    canEdit: role === "owner" || role === "admin",
    isOwner: role === "owner",
  };
}
