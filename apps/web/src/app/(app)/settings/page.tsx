import { UserSettings } from "@/components/dashboard/user-settings";
import { getDashboard } from "@/lib/dashboard";

export default async function SettingsPage() {
  const { user, demo } = await getDashboard();
  return <UserSettings user={user} isReadOnly={demo} />;
}
