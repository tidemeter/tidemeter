import { getPayload } from "payload";
import config from "@payload-config";
import { DEMO_PRIMARY_GOAL, isDemoMode } from "@/lib/demo";
import { getDashboardUser } from "@/lib/dashboard";
import { emailConfigured } from "@/lib/email";
import { readReportSettings } from "@/lib/reports/settings";
import { notFound } from "next/navigation";
import { requireWebsitePageAccess } from "@/lib/websites";
import { WebsiteSettings } from "@/components/dashboard/website-settings";

interface Props {
  params: Promise<{ websiteId: string }>;
}

async function personalReports(websiteId: number) {
  // Preview the seeded goal without creating a real subscription.
  if (isDemoMode()) return { weekly: true, goals: [DEMO_PRIMARY_GOAL] };
  if (!emailConfigured()) return null;
  const user = await getDashboardUser();
  if (!user) return null;
  return readReportSettings(await getPayload({ config }), user.id, websiteId);
}

export default async function WebsiteSettingsPage({ params }: Props) {
  const { websiteId: websiteParam } = await params;

  const access = await requireWebsitePageAccess(websiteParam, "/settings");
  if (!access) notFound();

  return (
    <WebsiteSettings
      key={access.publicId}
      publicId={access.publicId}
      isReadOnly={!access.canEdit}
      isDemo={isDemoMode()}
      reports={await personalReports(access.website.id)}
    />
  );
}
