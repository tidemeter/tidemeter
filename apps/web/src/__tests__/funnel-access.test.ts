import type { PayloadRequest } from "payload";
import { expect, it, vi } from "vitest";
import { Funnels } from "@/payload/collections/funnels";

const access = Funnels.access!;

function requestFor(role: "viewer" | "admin" | "owner") {
  const member = { team: 42, role };
  const payload = {
    findByID: vi.fn().mockResolvedValue({ team: 42, createdBy: 8 }),
    find: vi.fn().mockResolvedValue({ docs: [member] }),
  };
  const req = { user: { id: 8 }, payload } as unknown as PayloadRequest;
  return { req, find: payload.find };
}

it("blocks creating or moving a funnel to a viewer's team website", async () => {
  const { req } = requestFor("viewer");
  const data = { website: 1 };
  expect(await access.create!({ req, data })).toBe(false);
  expect(await access.update!({ req, data })).toBe(false);
});

it.each(["admin", "owner"] as const)(
  "allows a team %s to create funnels and checks the source on moves",
  async (role) => {
    const { req } = requestFor(role);
    const data = { website: 1 };
    expect(await access.create!({ req, data })).toBe(true);
    expect(await access.update!({ req, data })).toEqual({
      or: [
        {
          "website.team": { equals: null },
          "website.createdBy": { equals: 8 },
        },
        { "website.team": { in: [42] } },
      ],
    });
  },
);

it("includes viewers on reads and limits changes to editable sites", async () => {
  const { req, find } = requestFor("viewer");
  expect(await access.read!({ req })).toMatchObject({
    or: expect.arrayContaining([{ "website.team": { in: [42] } }]),
  });
  expect(find).toHaveBeenCalledWith(
    expect.objectContaining({ where: { user: { equals: 8 } } }),
  );
  find.mockResolvedValue({ docs: [] });
  for (const action of [access.update!, access.delete!]) {
    expect(await action({ req })).toEqual({
      "website.team": { equals: null },
      "website.createdBy": { equals: 8 },
    });
    expect(find).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { user: { equals: 8 }, role: { in: ["owner", "admin"] } },
      }),
    );
  }
});
