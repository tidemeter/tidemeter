import { notFound } from "next/navigation";
import { requireWebsitePageAccess } from "@/lib/websites";
import {
  visitorSegment,
  type JourneyParams,
  visitorPagination,
} from "@/lib/funnel-report";
import { reportProps, type ReportParams } from "@/lib/report";
import { getAnalyticsRepository } from "@/lib/analytics";
import { VisitorList } from "@/components/analytics/visitor-list";

interface Props {
  params: Promise<{ websiteId: string }>;
  searchParams: Promise<ReportParams & JourneyParams>;
}

export default async function VisitorsPage({ params, searchParams }: Props) {
  const { websiteId: websiteParam } = await params;
  const sp = await searchParams;

  const access = await requireWebsitePageAccess(websiteParam, "/visitors");
  if (!access) notFound();
  const props = reportProps(access, sp);
  const segment = await visitorSegment(
    access.numericId,
    access.website.domain,
    props.filters,
    sp,
  );
  if (!segment) notFound();

  const repo = await getAnalyticsRepository();
  const { page, pageSize, search } = visitorPagination(sp);
  const visitors = await repo.getVisitors(
    access.numericId,
    props.dateRange,
    page,
    pageSize,
    search,
    segment,
  );

  return (
    <VisitorList
      key={search}
      {...props}
      initialData={visitors}
      funnel={segment.funnel}
    />
  );
}
