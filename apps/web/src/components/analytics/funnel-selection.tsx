import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { VisitorSegment } from "@tidemeter/analytics";
import { reportHref } from "./use-report";

export function FunnelSelection({
  websiteId,
  funnel,
}: {
  websiteId: string;
  funnel: NonNullable<VisitorSegment["funnel"]>;
}) {
  const search = useSearchParams();
  const pathname = usePathname();
  const { step, outcome, steps } = funnel;
  const funnelUrl = reportHref(`/${websiteId}/funnels`, search, {
    funnelId: search.get("funnelId")!,
  });
  const cleared = new URLSearchParams(search);
  for (const key of ["funnelId", "step", "outcome", "page"])
    cleared.delete(key);

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-primary-50 px-4 py-3 text-sm text-primary-800 dark:bg-primary-500/10 dark:text-primary-200">
      <Link href={funnelUrl} className="underline underline-offset-2">
        Back to funnel
      </Link>
      <span className="flex-1 basis-52 font-medium">
        Step {step} · Reached {steps[step - 1].name}
        {outcome === "dropped" && ` and dropped off before ${steps[step].name}`}
      </span>
      <Link
        href={cleared.size ? `${pathname}?${cleared}` : pathname}
        className="underline underline-offset-2"
      >
        Clear funnel
      </Link>
    </div>
  );
}
