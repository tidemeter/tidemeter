// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { noteMarkers } from "@/components/analytics/time-series-chart";
import { TrafficChart } from "@/components/analytics/traffic-chart";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const launch = { date: "2026-03-01", text: "Pricing launch" };
const campaign = { ...launch, text: "Newsletter" };
const earlier = { date: "2026-02-28", text: "Previous release" };
const point = (date: string) => ({
  date,
  visitors: 1,
  pageviews: 2,
  sessions: 1,
});

it("groups same-day notes under the exact chart key without moving missing dates", () => {
  const day = point("2026-03-01 00:00:00+00");
  const notes = [earlier, launch, campaign];
  expect([...noteMarkers([day], "day", notes)]).toEqual([
    [day.date, [launch, campaign]],
  ]);
  const hours = [point("2026-03-01 05:00:00"), point("2026-03-01 09:00:00")];
  expect([...noteMarkers(hours, "hour", notes)]).toEqual([
    [hours[0].date, [launch, campaign]],
  ]);
});

it("places Sunday in the week starting Monday and separates adjacent months", () => {
  const week = [point("2026-02-23"), point("2026-03-02")];
  expect([...noteMarkers(week, "week", [earlier, launch])]).toEqual([
    [week[0].date, [earlier, launch]],
  ]);
  const months = [point("2026-02-01"), point("2026-03-01")];
  expect([...noteMarkers(months, "month", [earlier, launch])]).toEqual([
    [months[0].date, [earlier]],
    [months[1].date, [launch]],
  ]);
});

const request = vi.fn<typeof fetch>();
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

function render(
  canEdit: boolean,
  notes = [earlier, launch],
  revision = "revision",
) {
  if (!container.isConnected) {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("fetch", request);
    document.body.append(container);
    root = createRoot(container);
  }
  act(() =>
    root.render(
      <TrafficChart
        websiteId="site"
        websiteUpdatedAt={revision}
        canEdit={canEdit}
        dateRange={{
          from: new Date("2026-03-01T10:00:00Z"),
          to: new Date("2026-03-02T00:15:00Z"),
        }}
        notes={notes}
        series={{ interval: "day", data: [] }}
        previous={[]}
      />,
    ),
  );
  act(() => vi.runOnlyPendingTimers());
}

function button(name: string) {
  return Array.from(container.querySelectorAll("button")).find(
    (item) => item.textContent === name,
  )!;
}

afterEach(() => {
  if (container.isConnected) act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("shows only in-range notes to viewers, even with no traffic", () => {
  render(false);
  expect(container.textContent).toContain(launch.text);
  expect(container.textContent).not.toContain(earlier.text);
  expect(container.querySelector("button")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("keeps a draft after an unrelated refresh and saves the latest list", async () => {
  request.mockResolvedValueOnce(Response.json({}));
  const original = { ...launch, text: "Pricing launch\nVersion 2" };
  render(true, [original]);
  act(() => button("Edit").click());
  const text = container.querySelector<HTMLTextAreaElement>('[name="text"]')!;
  expect(text.value).toBe(original.text);
  text.value = " Newsletter ";
  render(true, [earlier, { ...original }], "updated");
  await act(async () => button("Save note").click());
  expect(request).toHaveBeenCalledWith(
    "/api/dashboard/websites/site",
    expect.objectContaining({
      method: "PATCH",
      headers: expect.objectContaining({ "If-Match": '"updated"' }),
      body: JSON.stringify({ chartNotes: [earlier, campaign] }),
    }),
  );
  expect(refresh).toHaveBeenCalledOnce();
});

it("closes the editor when another person replaced the original note", () => {
  render(true);
  act(() => button("Edit").click());
  render(true, [earlier, campaign], "updated");
  expect(container.querySelector("form")).toBeNull();
  expect(container.textContent).toContain(campaign.text);
  expect(request).not.toHaveBeenCalled();
});

it("refreshes stale notes without retrying a deletion", async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 412 }));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(true);
  await act(async () => button("Delete").click());
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][1]?.body).toBe(
    JSON.stringify({ chartNotes: [earlier] }),
  );
  expect(refresh).toHaveBeenCalledOnce();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "changed",
  );
});
