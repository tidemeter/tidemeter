import { notFound } from "next/navigation";
import { requireWebsitePageAccess } from "@/lib/websites";
import { reportProps, type ReportParams } from "@/lib/report";
import { RetentionPage } from "@/components/analytics/retention-page";

interface Props {
  params: Promise<{ websiteId: string }>;
  searchParams: Promise<ReportParams>;
}

export default async function RetentionRoute({ params, searchParams }: Props) {
  const { websiteId: websiteParam } = await params;
  const sp = await searchParams;

  const access = await requireWebsitePageAccess(websiteParam, "/retention");
  if (!access) notFound();
  return <RetentionPage {...reportProps(access, sp, 90)} />;
}
