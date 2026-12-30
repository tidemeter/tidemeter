// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TrackingCode } from "@/components/dashboard/tracking-code";

let card: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  card = document.createElement("div");
  root = createRoot(card);
  act(() =>
    root.render(
      <TrackingCode
        publicId="site"
        origin="https://analytics.example"
        isDemo={false}
      />,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

function select(value: string, index = 0) {
  const field = card.querySelectorAll("select")[index];
  act(() => {
    field.value = value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function enter(selector: string, value: string) {
  const field = card.querySelector<HTMLInputElement>(selector)!;
  // Use the native setter so React detects the change, including on range inputs.
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!;
  act(() => {
    setter.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function attributes() {
  return card.querySelector("details ~ div code")?.textContent;
}

it("generates opt-in script and element snippets without saving settings", () => {
  expect(card.textContent).toContain(
    '<script defer data-website-id="site" src="https://analytics.example/t.js"></script>',
  );
  expect(attributes()).toBe('data-tm-click="signup_click"');
  expect(card.querySelector("details")!.open).toBe(false);

  act(() =>
    card.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  expect(card.textContent).toContain('data-track-outbound="true"');
  expect(card.textContent).toContain("destination_domain");
  expect(card.querySelector("a")?.getAttribute("href")).toBe(
    "/site?view=goals&type=event&value=outbound_click",
  );

  select("view");
  expect(attributes()).toBe('data-tm-view="pricing_view"');
  enter("input[maxlength]", 'sale" onclick="oops');
  expect(attributes()).toBeUndefined();
  expect(
    card.querySelector("input[maxlength]")!.getAttribute("aria-invalid"),
  ).toBe("true");
  enter("input[maxlength]", "sale_view");
  expect(attributes()).toBe('data-tm-view="sale_view"');
});

it("only includes non-default visibility settings on views", () => {
  select("view");
  enter("input[type=range]", "75");
  select("500", 1);
  expect(attributes()).toBe(
    'data-tm-view="pricing_view"\ndata-tm-view-percent="75"\ndata-tm-view-ms="500"',
  );

  select("click");
  expect(attributes()).toBe('data-tm-click="signup_click"');
  expect(card.querySelector("input[type=range]")).toBeNull();

  select("view");
  enter("input[type=range]", "1");
  expect(attributes()).toBe(
    'data-tm-view="pricing_view"\ndata-tm-view-ms="500"',
  );
  select("0", 1);
  expect(attributes()).toBe('data-tm-view="pricing_view"');
});

it("escapes custom values, validates keys and keeps each interaction's properties separate", () => {
  const add = card.querySelector<HTMLButtonElement>("details button")!;
  const key = '[aria-label="Property 1 key"]';
  const value = '[aria-label="Property 1 value"]';
  act(() => add.click());
  enter(key, "plan");
  expect(attributes()).toBeUndefined();
  enter(value, 'Pro & "team" <trial>');
  expect(attributes()).toContain(
    'data-tm-prop-plan="Pro &amp; &quot;team&quot; &lt;trial&gt;"',
  );

  select("view");
  expect(attributes()).toBe('data-tm-view="pricing_view"');
  act(() => add.click());
  enter(key, 'bad" onclick="oops');
  enter(value, "pro");
  expect(attributes()).toBeUndefined();
  enter(key, "plan");
  expect(attributes()).toContain('data-tm-prop-plan="pro"');

  act(() => add.click());
  enter('[aria-label="Property 2 key"]', "plan");
  expect(attributes()).toBeUndefined();
  expect(card.querySelector("[role=alert]")?.textContent).toContain(
    "only once",
  );
  act(() =>
    card
      .querySelector<HTMLButtonElement>('[aria-label="Remove property 2"]')!
      .click(),
  );
  expect(attributes()).toContain('data-tm-prop-plan="pro"');
});
