// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { DateRangePicker, type DateRange } from "@tidemeter/ui";

const rolling = {
  from: new Date("2026-03-01T10:30:00Z"),
  to: new Date("2026-03-08T10:30:00Z"),
  label: "Last 7 days",
};
const comparison = {
  from: new Date("2026-04-04T00:00:00Z"),
  to: new Date("2026-04-08T23:59:59.999Z"),
};

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function open(value: DateRange, allowComparison = true) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom does not implement the native dialog methods.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.dispatchEvent(new Event("close"));
  };

  document.body.append(container);
  root = createRoot(container);
  const onChange = vi.fn();
  act(() =>
    root.render(
      <DateRangePicker
        value={value}
        allowComparison={allowComparison}
        onChange={onChange}
      />,
    ),
  );
  const trigger = container.querySelector("button")!;
  act(() => trigger.click());
  const dialog = container.querySelector("dialog")!;
  function select(mode: string) {
    const field = dialog.querySelector("select")!;
    act(() => {
      field.value = mode;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  function click(label: string) {
    const button = [...dialog.querySelectorAll("button")].find(
      (item) => item.textContent === label,
    )!;
    act(() => button.click());
  }
  function setDate(name: string, value: string) {
    const field = dialog.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    act(() => {
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  return { onChange, dialog, trigger, click, select, setDate };
}

it("applies inclusive UTC dates, allowing a single day and an independent comparison", () => {
  const { onChange, click, select, setDate } = open(rolling);
  setDate("from", "2026-03-08");
  setDate("to", "2026-03-08");
  select("custom");
  setDate("compareFrom", "2026-04-04");
  setDate("compareTo", "2026-04-08");
  click("Apply");
  expect(onChange).toHaveBeenCalledWith({
    from: new Date("2026-03-08T00:00:00Z"),
    to: new Date("2026-03-08T23:59:59.999Z"),
    label: "Custom",
    comparison,
  });
});

it("rejects incomplete or reversed periods and discards changes on cancel", () => {
  const { onChange, dialog, click, select, setDate } = open(rolling);
  setDate("to", "2026-02-28");
  click("Apply");
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "date range",
  );
  setDate("to", "2026-03-03");
  select("custom");
  click("Apply");
  setDate("compareFrom", "2026-03-06");
  setDate("compareTo", "2026-03-05");
  click("Apply");
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "comparison",
  );
  click("Cancel");
  expect(onChange).not.toHaveBeenCalled();
  expect(container.querySelector("dialog")).toBeNull();
});

it("keeps both periods within the dates supported by both databases", () => {
  const { dialog, setDate, select, click, onChange } = open(rolling);
  setDate("from", "1969-12-31");
  click("Apply");
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "1970-01-01",
  );
  setDate("from", "1970-01-01");
  select("custom");
  setDate("compareFrom", "2106-02-01");
  setDate("compareTo", "2106-02-07");
  click("Apply");
  expect(onChange).not.toHaveBeenCalled();
  setDate("compareTo", "2106-02-06");
  click("Apply");
  expect(onChange).toHaveBeenCalledOnce();
});

it("restores automatic comparison without rounding the rolling range", () => {
  const { trigger, select, click, onChange } = open({ ...rolling, comparison });
  expect(trigger.textContent).toContain("vs Apr");
  select("previous");
  click("Apply");
  expect(onChange).toHaveBeenCalledWith({ ...rolling, comparison: undefined });
});

it("applies the comparison shown in the dialog when choosing a preset", () => {
  const { select, click, onChange } = open({ ...rolling, comparison });
  select("previous");
  click("Today");
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ label: "Today", comparison: undefined }),
  );
});

it("accepts a newly entered comparison with a one-click preset", () => {
  const { select, click, setDate, onChange } = open(rolling);
  select("custom");
  setDate("compareFrom", "2026-04-04");
  setDate("compareTo", "2026-04-08");
  click("Last 30 days");
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ label: "Last 30 days", comparison }),
  );
});

it("rounds only the edited dates even when the calendar days match the preset", () => {
  const partial = { ...comparison, from: new Date("2026-04-04T10:00:00Z") };
  const { click, setDate, onChange } = open({
    ...rolling,
    comparison: partial,
  });
  setDate("from", "2026-03-02");
  setDate("from", "2026-03-01");
  click("Apply");
  expect(onChange).toHaveBeenCalledWith({
    from: new Date("2026-03-01T00:00:00Z"),
    to: new Date("2026-03-08T23:59:59.999Z"),
    label: "Custom",
    comparison: partial,
  });
});

it("edits custom dates without losing the comparison on a single-period report", () => {
  const { trigger, setDate, click, onChange } = open(
    { ...rolling, label: "Custom", comparison },
    false,
  );
  expect(trigger.textContent).toContain("Mar");
  expect(trigger.textContent).not.toContain("vs");
  setDate("from", "2026-03-05");
  click("Apply");
  expect(onChange).toHaveBeenCalledWith({
    from: new Date("2026-03-05T00:00:00Z"),
    to: new Date("2026-03-08T23:59:59.999Z"),
    label: "Custom",
    comparison,
  });
});

it("keeps the comparison when using a preset on a single-period report", () => {
  const { dialog, click, onChange } = open({ ...rolling, comparison }, false);
  expect(dialog.querySelector("select")).toBeNull();
  click("Last 30 days");
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ label: "Last 30 days", comparison }),
  );
});
