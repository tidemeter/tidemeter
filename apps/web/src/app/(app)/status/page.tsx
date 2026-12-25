import { SystemStatus } from "@/components/dashboard/system-status";
import { isDemoMode } from "@/lib/demo";

export default function StatusPage() {
  return <SystemStatus isDemoMode={isDemoMode()} />;
}
