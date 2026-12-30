import { expect, it, vi } from "vitest";
import { Websites } from "@/payload/collections/websites";

it("removes only the deleted website's dependent records in the same transaction", async () => {
  const deleteMany = vi.fn();
  const req = { payload: { db: { deleteMany } } };
  const beforeDelete = Websites.hooks?.beforeDelete?.[0];
  if (!beforeDelete) throw new Error("Missing website deletion hook");

  await beforeDelete({ id: 42, req } as never);

  const where = { website: { equals: 42 } };
  expect(deleteMany).toHaveBeenCalledTimes(3);
  expect(deleteMany).toHaveBeenCalledWith({
    collection: "report-subscriptions",
    where,
    req,
  });
  expect(deleteMany).toHaveBeenCalledWith({
    collection: "funnels",
    where,
    req,
  });
  expect(deleteMany).toHaveBeenCalledWith({
    collection: "api-keys",
    where,
    req,
  });
});
