import type { CollectionConfig, PayloadRequest } from "payload";
import { isWebsiteRowId } from "@/lib/validation";
import {
  getWebsitePermissions,
  websiteAccessFilter,
} from "@/lib/website-access";

// Access filters apply to existing rows. Check the target on create and move.
async function canEditWebsite(req: PayloadRequest, id: unknown) {
  if (!req.user || !isWebsiteRowId(id)) return false;

  const website = await req.payload.findByID({
    collection: "websites",
    id: Number(id),
    select: { createdBy: true, team: true },
    depth: 0,
    disableErrors: true,
    req,
  });
  if (!website) return false;
  const permissions = await getWebsitePermissions(
    req.payload,
    req.user,
    website,
  );
  return permissions?.canEdit === true;
}

export const Funnels: CollectionConfig = {
  slug: "funnels",
  admin: {
    useAsTitle: "name",
    defaultColumns: ["name", "website", "createdAt"],
  },
  fields: [
    {
      name: "name",
      type: "text",
      required: true,
      label: "Funnel Name",
    },
    {
      name: "website",
      type: "relationship",
      relationTo: "websites",
      required: true,
      label: "Website",
    },
    {
      name: "steps",
      type: "array",
      required: true,
      minRows: 2,
      maxRows: 10,
      label: "Funnel Steps",
      fields: [
        {
          name: "name",
          type: "text",
          required: true,
          label: "Step Name",
          admin: { description: "e.g. Homepage, Pricing, Sign Up" },
        },
        {
          name: "matchType",
          type: "select",
          required: true,
          defaultValue: "url_path",
          options: [
            { label: "Page URL (path)", value: "url_path" },
            { label: "Custom Event", value: "event_name" },
          ],
        },
        {
          name: "matchOperator",
          type: "select",
          required: true,
          defaultValue: "equals",
          options: [
            { label: "Equals", value: "equals" },
            { label: "Contains", value: "contains" },
            { label: "Starts with", value: "starts_with" },
          ],
        },
        {
          name: "matchValue",
          type: "text",
          required: true,
          label: "Match Value",
          admin: { description: "e.g. /pricing or signup_click" },
        },
      ],
    },
    {
      name: "createdBy",
      type: "relationship",
      relationTo: "users",
      admin: { readOnly: true },
    },
  ],
  hooks: {
    beforeValidate: [
      ({ req, operation, data }) => {
        if (operation === "create" && req.user && data) {
          data.createdBy = Number(req.user.id);
        }
        return data;
      },
    ],
  },
  access: {
    create: ({ req, data, collectionConfig }) => {
      // Payload checks whether to show the create form before a site is selected.
      if (collectionConfig && data === undefined) return !!req.user;
      return canEditWebsite(req, data?.website);
    },
    read: ({ req }) => websiteAccessFilter(req, "read", "website."),
    update: async ({ req, data }) => {
      if (
        data?.website !== undefined &&
        !(await canEditWebsite(req, data.website))
      ) {
        return false;
      }
      return websiteAccessFilter(req, "write", "website.");
    },
    delete: ({ req }) => websiteAccessFilter(req, "write", "website."),
  },
};
