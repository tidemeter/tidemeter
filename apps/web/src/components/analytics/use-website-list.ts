import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ChartNote } from "@/lib/chart-notes";
import type { SavedSegment } from "@/lib/segments";

// Both lists are saved in full. Send the revision to detect stale tabs.
export function useWebsiteList(websiteId: string, websiteUpdatedAt: string) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function save(
    change: { chartNotes: ChartNote[] } | { savedSegments: SavedSegment[] },
    onSaved: () => void,
  ) {
    setError("");
    startTransition(async () => {
      try {
        const response = await fetch(`/api/dashboard/websites/${websiteId}`, {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "If-Match": `"${websiteUpdatedAt}"`,
          },
          body: JSON.stringify(change),
        });
        if (response.status === 412) {
          setError(
            "Website settings changed. Review the refreshed list and try again.",
          );
          router.refresh();
          return;
        }
        if (response.status === 400) {
          setError((await response.json()).error);
          return;
        }
        if (!response.ok) throw new Error();
        onSaved();
        router.refresh();
      } catch {
        setError(
          "Could not save your changes. Check your access and try again.",
        );
      }
    });
  }

  return { save, pending, error, clearError: () => setError("") };
}
