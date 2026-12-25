import { describe, expect, it, vi } from "vitest";
import {
  applyWebsiteBeforeChange,
  generatePublicId,
} from "@/payload/collections/websites";
import { getWebsitePermissions } from "@/lib/website-access";

const PUBLIC_ID_RE = /^[A-Za-z0-9_-]{16}$/;

describe("generatePublicId", () => {
  it("produces a 16-char URL-safe base64url id", () => {
    for (let i = 0; i < 100; i++) {
      expect(generatePublicId()).toMatch(PUBLIC_ID_RE);
    }
  });

  it("is non-sequential / unique across calls", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => generatePublicId()));
    expect(ids.size).toBe(1000);
  });
});

describe("applyWebsiteBeforeChange", () => {
  it("generates a publicId and sets createdBy on create", () => {
    const data = applyWebsiteBeforeChange({
      req: { user: { id: 7 } },
      operation: "create",
      data: { name: "Acme", domain: "acme.com" },
      originalDoc: null,
    });
    expect(data.publicId).toMatch(PUBLIC_ID_RE);
    expect(data.createdBy).toBe(7);
  });

  it("always generates the publicId server-side on create (ignores client value)", () => {
    const data = applyWebsiteBeforeChange({
      req: { user: { id: 1 } },
      operation: "create",
      data: { publicId: "ProvidedId012345" },
      originalDoc: null,
    });
    expect(data.publicId).not.toBe("ProvidedId012345");
    expect(data.publicId).toMatch(PUBLIC_ID_RE);
  });

  it("keeps the existing publicId unchanged on update (immutable)", () => {
    const data = applyWebsiteBeforeChange({
      req: { user: { id: 1 } },
      operation: "update",
      data: { name: "Renamed" },
      originalDoc: { publicId: "StablePub1234567" },
    });
    expect(data.publicId).toBe("StablePub1234567");
  });

  it("ignores a client-supplied publicId on update (cannot be rotated via PATCH)", () => {
    const data = applyWebsiteBeforeChange({
      req: { user: { id: 1 } },
      operation: "update",
      data: { publicId: "AttackerValue000" },
      originalDoc: { publicId: "StablePub1234567" },
    });
    expect(data.publicId).toBe("StablePub1234567");
  });

  it("backfills a legacy row that never had a publicId on update", () => {
    const data = applyWebsiteBeforeChange({
      req: { user: { id: 1 } },
      operation: "update",
      data: { name: "Legacy" },
      originalDoc: { publicId: null },
    });
    expect(data.publicId).toMatch(PUBLIC_ID_RE);
  });
});

describe("getWebsitePermissions", () => {
  const personal = { createdBy: 5 };
  const teamSite = { ...personal, team: 10 };
  const payload = { find: vi.fn() };
  const owner = { canEdit: true, isOwner: true };

  it("denies an unauthenticated user", async () => {
    expect(await getWebsitePermissions(payload, null, personal)).toBeNull();
  });

  it.each([5, "5"])("allows a personal site creator with id %j", async (id) => {
    expect(await getWebsitePermissions(payload, { id }, personal)).toEqual(
      owner,
    );
  });

  it("denies a non-creator of a personal site", async () => {
    expect(
      await getWebsitePermissions(payload, { id: 9 }, personal),
    ).toBeNull();
  });

  it("denies the creator of a team site after leaving the team", async () => {
    payload.find.mockResolvedValueOnce({ docs: [] });
    expect(
      await getWebsitePermissions(payload, { id: 5 }, teamSite),
    ).toBeNull();
  });

  it("allows global admins on both personal and team sites", async () => {
    const admin = { id: 9, roles: ["admin"] };
    expect(await getWebsitePermissions(payload, admin, personal)).toEqual(
      owner,
    );
    expect(await getWebsitePermissions(payload, admin, teamSite)).toEqual(
      owner,
    );
  });
});
