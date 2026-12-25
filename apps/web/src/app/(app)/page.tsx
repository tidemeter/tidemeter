import { redirect } from "next/navigation";
import { WebsiteList } from "@/components/dashboard/website-list";
import { getDashboard } from "@/lib/dashboard";

export default async function HomePage() {
  const { websites, demo } = await getDashboard();
  if (demo && websites[0]) redirect(`/${websites[0].id}`);

  return <WebsiteList websites={websites} isDemoMode={demo} />;
}
