// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import {
  GoalTrendChart,
  goalNoteMarkers,
} from "@/components/analytics/goal-trend-chart";
import type { GoalPoint } from "@/lib/goal-trends";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

const noSessions = {
  sessions: 0,
  convertedSessions: 0,
  completions: 0,
  conversionRate: null,
};
const day = 86_400_000;
const start = Date.parse("2026-03-01T10:00:00Z");
const iso = (offset: number) => new Date(start + offset).toISOString();
function points(step: number): GoalPoint[] {
  return [0, 1, 2].map((index) => ({
    index,
    from: iso(index * step),
    to: iso((index + 1) * step - 1),
    previousFrom: iso((index - 3) * step),
    previousTo: iso((index - 2) * step - 1),
    current:
      index === 0
        ? { ...noSessions, sessions: 2, conversionRate: 0 }
        : noSessions,
    previous: {
      sessions: 2,
      convertedSessions: 1,
      completions: 3,
      conversionRate: 50,
    },
  }));
}

const launch = { date: "2026-03-01", text: "Pricing launch" };
const campaign = { date: "2026-03-02", text: "Campaign" };

it("marks each note once on its UTC date or the interval containing it", () => {
  const hour = day / 24;
  expect([...goalNoteMarkers(points(hour), [launch, campaign])]).toEqual([
    [iso(0), [launch]],
  ]);
  const lastDay = { date: "2026-03-04", text: "Follow-up" };
  expect([
    ...goalNoteMarkers(points(day), [launch, campaign, lastDay]),
  ]).toEqual([
    [iso(0), [launch]],
    [iso(day), [campaign]],
    [iso(2 * day), [lastDay]],
  ]);
  const release = { date: "2026-03-13", text: "Deploy" };
  expect([...goalNoteMarkers(points(7 * day), [release])]).toEqual([
    [iso(7 * day), [release]],
  ]);
});

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

afterEach(() => {
  if (container.isConnected) act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("selects zero and empty intervals with the chart or keyboard and dates new notes", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 500, 190),
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(500);
  document.body.append(container);
  root = createRoot(container);
  const onSelect = vi.fn();
  const data = points(day);
  function render(selected: number | null) {
    act(() =>
      root.render(
        <GoalTrendChart
          points={data}
          selected={selected}
          onSelect={onSelect}
          websiteId="website"
          websiteUpdatedAt="revision"
          canEdit
          dateRange={{ from: new Date(data[0].from), to: new Date(data[2].to) }}
          notes={[launch, campaign]}
        />,
      ),
    );
  }
  render(null);
  const charts = container.querySelectorAll(".recharts-wrapper");
  expect(charts).toHaveLength(2);
  for (const chart of charts) {
    for (const [index, clientX] of [75, 265].entries()) {
      act(() => {
        chart.dispatchEvent(
          new MouseEvent("click", { bubbles: true, clientX, clientY: 100 }),
        );
      });
      expect(onSelect).toHaveBeenLastCalledWith(index);
    }
  }
  act(() => {
    charts[0].dispatchEvent(
      new MouseEvent("mouseover", { bubbles: true, clientX: 75, clientY: 100 }),
    );
  });
  expect(charts[0].textContent).toContain("50.00% · 3 completions");
  expect(charts[0].textContent).toContain("1 of 2 sessions converted");
  expect(charts[0].textContent).toContain(launch.text);
  expect(charts[0].textContent).not.toContain(campaign.text);
  const select = container.querySelector("select")!;
  expect(select.options[1].textContent).toContain(" – ");
  expect(select.options[1].text).toContain("0.00% · 0 completions");
  expect(select.options[2].text).toContain("No eligible sessions");
  act(() => {
    select.value = "1";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onSelect).toHaveBeenLastCalledWith(1);
  render(1);
  expect(select.value).toBe("1");
  expect(container.querySelector('a[href="#goal-sources"]')).not.toBeNull();
  act(() => {
    select.value = "";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(onSelect).toHaveBeenLastCalledWith(null);
  const add = [...container.querySelectorAll("button")].find(
    (item) => item.textContent === "Add note",
  )!;
  act(() => add.click());
  expect(
    container.querySelector<HTMLInputElement>('[name="date"]')?.value,
  ).toBe("2026-03-02");
});
