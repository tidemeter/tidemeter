import { redirect } from "next/navigation";
import { WebsiteList } from "@/components/dashboard/website-list";
import { getDashboard } from "@/lib/dashboard";
import { isDemoMode } from "@/lib/demo";

export default async function DashboardPage() {
  if (!isDemoMode()) redirect("/");

  const { websites } = await getDashboard();
  return <WebsiteList websites={websites} isDemoMode />;
}
