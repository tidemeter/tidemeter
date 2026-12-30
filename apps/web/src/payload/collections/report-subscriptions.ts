import type { CollectionConfig } from "payload";

// Only the dashboard's account-scoped route and the delivery worker use this
// collection. Delivery cursors must never be writable through the public API.
export const ReportSubscriptions: CollectionConfig = {
  slug: "report-subscriptions",
  admin: { hidden: true },
  endpoints: false,
  graphQL: false,
  lockDocuments: false,
  access: {
    create: () => false,
    read: () => false,
    update: () => false,
    delete: () => false,
  },
  indexes: [{ fields: ["user", "website"], unique: true }],
  fields: [
    { name: "user", type: "relationship", relationTo: "users", required: true },
    {
      name: "website",
      type: "relationship",
      relationTo: "websites",
      required: true,
    },
    { name: "weeklyAt", type: "date", index: true },
    { name: "alertsThrough", type: "date", index: true },
    { name: "goals", type: "json", required: true },
  ],
};
