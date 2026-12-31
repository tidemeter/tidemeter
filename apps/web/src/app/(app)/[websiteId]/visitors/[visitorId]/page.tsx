import { notFound } from "next/navigation";
import { requireWebsitePageAccess } from "@/lib/websites";
import { visitorSegment, type JourneyParams } from "@/lib/funnel-report";
import { reportProps, type ReportParams } from "@/lib/report";
import { getAnalyticsRepository } from "@/lib/analytics";
import { getPreviousPeriod } from "@/lib/utils/date";
import { databaseText } from "@/lib/validation";
import { VisitorProfile } from "@/components/analytics/visitor-profile";

interface Props {
  params: Promise<{ websiteId: string; visitorId: string }>;
  searchParams: Promise<
    ReportParams & JourneyParams & { session?: string; sessionPeriod?: string }
  >;
}

export default async function VisitorProfilePage({
  params,
  searchParams,
}: Props) {
  const { websiteId: websiteParam, visitorId } = await params;
  const sp = await searchParams;

  const access = await requireWebsitePageAccess(
    websiteParam,
    `/visitors/${visitorId}`,
  );
  if (!access) notFound();
  const props = reportProps(access, sp, 90);
  const segment = await visitorSegment(
    access.numericId,
    access.website.domain,
    props.filters,
    sp,
  );
  if (!segment) notFound();
  if (sp.session !== undefined) {
    const id = databaseText.min(1).max(64).safeParse(sp.session);
    if (!id.success || segment.funnel) notFound();
    segment.sessionId = id.data;
  }

  const repo = await getAnalyticsRepository();
  const profile = await repo.getVisitorProfile(
    access.numericId,
    visitorId,
    segment.sessionId && sp.sessionPeriod === "previous"
      ? (props.dateRange.comparison ?? getPreviousPeriod(props.dateRange))
      : props.dateRange,
    segment,
  );
  if (!profile) notFound();

  return (
    <VisitorProfile
      websiteId={access.publicId}
      websiteName={access.website.name}
      profile={profile}
      funnel={segment.funnel}
    />
  );
}
