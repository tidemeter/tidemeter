import { notFound } from "next/navigation";
import { requireWebsitePageAccess } from "@/lib/websites";
import { getAnalyticsRepository } from "@/lib/analytics";
import { siteFunnels } from "@/lib/funnel-report";
import { reportProps, type ReportParams } from "@/lib/report";
import { FunnelsPage } from "@/components/analytics/funnels-page";

interface Props {
  params: Promise<{ websiteId: string }>;
  searchParams: Promise<ReportParams & { funnelId?: string }>;
}

export default async function FunnelsRoute({ params, searchParams }: Props) {
  const { websiteId: websiteParam } = await params;
  const sp = await searchParams;

  const access = await requireWebsitePageAccess(websiteParam, "/funnels");
  if (!access) notFound();
  const props = reportProps(access, sp);
  const funnels = await siteFunnels(access.numericId);
  const selected =
    sp.funnelId === undefined
      ? funnels[0]
      : funnels.find((funnel) => String(funnel.id) === sp.funnelId);
  if (sp.funnelId !== undefined && !selected) notFound();

  let result = null;
  if (selected) {
    const repo = await getAnalyticsRepository();
    result = await repo.getFunnelResult({
      websiteId: access.numericId,
      domain: access.website.domain,
      dateRange: props.dateRange,
      filters: props.filters,
      steps: selected.steps,
    });
  }

  return (
    <FunnelsPage
      key={selected?.id}
      {...props}
      funnels={funnels.map(({ id, name }) => ({ id, name }))}
      selected={selected}
      result={result}
    />
  );
}
