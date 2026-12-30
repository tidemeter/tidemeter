import type { CollectionConfig } from "payload";
import { DEMO_EMAIL, isDemoMode } from "@/lib/demo";

export const Users: CollectionConfig = {
  slug: "users",
  // Keep the schema identical, but don't accept logins or old demo cookies.
  auth: isDemoMode()
    ? { disableLocalStrategy: { enableFields: true, optionalPassword: true } }
    : true,
  admin: {
    useAsTitle: "email",
    defaultColumns: ["email", "displayName", "roles"],
  },
  hooks: {
    beforeDelete: [
      async ({ id, req }) => {
        await req.payload.db.deleteMany({
          collection: "report-subscriptions",
          where: { user: { equals: id } },
          req,
        });
      },
    ],
  },
  fields: [
    {
      name: "displayName",
      type: "text",
      label: "Display Name",
    },
    {
      name: "roles",
      type: "select",
      hasMany: true,
      required: true,
      defaultValue: ["user"],
      options: [
        { label: "Admin", value: "admin" },
        { label: "User", value: "user" },
      ],
      saveToJWT: true,
      access: {
        // Only admins can change roles
        update: ({ req }) => {
          const roles = req.user?.roles;
          return Array.isArray(roles) && roles.includes("admin");
        },
      },
    },
    {
      name: "avatarUrl",
      type: "text",
      label: "Avatar URL",
      admin: { description: "URL to user avatar image" },
    },
  ],
  access: {
    // Only admins can create users (PayloadCMS handles first-user setup automatically)
    create: ({ req }) => {
      if (!req.user) return false;
      const roles = req.user?.roles;
      return Array.isArray(roles) && roles.includes("admin");
    },
    // Users can read their own profile; admins can read all
    read: ({ req }) => {
      const roles = req.user?.roles;
      if (Array.isArray(roles) && roles.includes("admin")) return true;
      if (req.user) return { id: { equals: req.user.id } };
      return false;
    },
    // Users can update their own profile; admins can update all
    update: ({ req }) => {
      const roles = req.user?.roles;
      const isAdmin = Array.isArray(roles) && roles.includes("admin");

      if (isAdmin) return true;

      if (isDemoMode() && req.user?.email === DEMO_EMAIL) return false;

      if (req.user) return { id: { equals: req.user.id } };
      return false;
    },
    // Only admins can delete users
    delete: ({ req }) => {
      const roles = req.user?.roles;
      return Array.isArray(roles) && roles.includes("admin");
    },
  },
};
