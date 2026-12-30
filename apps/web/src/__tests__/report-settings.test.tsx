// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ReportSettingsForm } from "@/components/dashboard/report-settings";
import type { ReportSettings } from "@/lib/reports/settings";

const request = vi.fn<typeof fetch>();
const card = document.createElement("div");
let root: ReturnType<typeof createRoot>;

function render(initial: ReportSettings, isDemo = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", request);
  document.body.append(card);
  root = createRoot(card);
  act(() =>
    root.render(
      <ReportSettingsForm publicId="site" initial={initial} isDemo={isDemo} />,
    ),
  );
}

afterEach(() => {
  act(() => root.unmount());
  card.remove();
  request.mockReset();
  vi.unstubAllGlobals();
});

function button(label: string) {
  return Array.from(card.querySelectorAll("button")).find(
    (button) => button.textContent === label,
  )!;
}

it("saves personal weekly and page notifications together and lets the user unsubscribe", async () => {
  const subscription = {
    weekly: true,
    goals: [{ type: "page", value: "/thank-you" }],
  };
  const off = { weekly: false, goals: [] };
  request
    .mockResolvedValueOnce(Response.json(subscription))
    .mockResolvedValueOnce(Response.json(off));
  render(off);
  expect(request).not.toHaveBeenCalled();
  const weekly = card.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  )!;
  expect(weekly.checked).toBe(false);
  act(() => weekly.click());
  act(() => button("Add goal").click());
  const type = card.querySelector("select")!;
  act(() => {
    type.value = "page";
    type.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const path = card.querySelector<HTMLInputElement>("input[list]")!;
  act(() => {
    path.setRangeText("/thank-you");
    path.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => button("Save reports").click());
  expect(request).toHaveBeenCalledWith(
    "/api/dashboard/websites/site/reports",
    expect.objectContaining({
      method: "PUT",
      credentials: "include",
      body: JSON.stringify(subscription),
    }),
  );
  expect(card.textContent).toContain("Report preferences saved.");
  act(() => weekly.click());
  act(() => button("Remove").click());
  await act(async () => button("Save reports").click());
  expect(request.mock.lastCall?.[1]?.body).toBe(JSON.stringify(off));
});

it("keeps the selected goals on save failure and limits the selection to five", async () => {
  request.mockResolvedValueOnce(
    Response.json({ error: "Choose different goals." }, { status: 400 }),
  );
  render({
    weekly: false,
    goals: Array.from({ length: 5 }, () => ({
      type: "event",
      value: "signup",
    })),
  });
  expect(button("Add goal").disabled).toBe(true);
  await act(async () => button("Save reports").click());
  expect(card.querySelector('[role="status"]')?.textContent).toBe(
    "Choose different goals.",
  );
  expect(card.querySelectorAll("select")).toHaveLength(5);
});

it("loads suggestions on demand and shows only the matching goal type", async () => {
  request.mockResolvedValueOnce(
    Response.json({ events: ["signup"], pages: ["/welcome"] }),
  );
  render({ weekly: false, goals: [] });
  act(() => button("Add goal").click());
  expect(request).not.toHaveBeenCalled();
  await act(async () =>
    card.querySelector<HTMLInputElement>("input[list]")!.focus(),
  );
  expect(request).toHaveBeenCalledWith("/api/stats/site/goals?period=30d", {
    credentials: "include",
  });
  expect(card.querySelector("datalist")?.options).toHaveLength(1);
  expect(card.querySelector("datalist")?.options[0].value).toBe("signup");
});

it("keeps sample reports read-only and sends no requests in the demo", () => {
  render({ weekly: true, goals: [{ type: "event", value: "signup" }] }, true);
  expect(card.querySelector("fieldset")?.disabled).toBe(true);
  act(() => button("Save reports").click());
  expect(request).not.toHaveBeenCalled();
});
