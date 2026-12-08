import { beforeEach, describe, expect, it } from "vitest";
import { overlayIsOpen } from "./overlays";

const mount = (attrs: Record<string, string>, text = "") => {
  const el = document.createElement("div");
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  document.body.replaceChildren(el);
};

beforeEach(() => {
  document.body.replaceChildren();
});

describe("overlayIsOpen", () => {
  it("is false for an ordinary list", () => {
    mount({ "data-row-header": "", tabindex: "0" }, "a row");
    expect(overlayIsOpen()).toBe(false);
  });

  it.each(["dialog", "menu"])("detects an open %s", (role) => {
    mount({ role }, "overlay");
    expect(overlayIsOpen()).toBe(true);
  });

  it("ignores an overlay that stays mounted but hidden while closed", () => {
    mount({ role: "menu", "aria-hidden": "true" });
    expect(overlayIsOpen()).toBe(false);
  });

  it("goes back to false once the overlay unmounts", () => {
    mount({ role: "dialog" }, "overlay");
    document.querySelector('[role="dialog"]')!.remove();
    expect(overlayIsOpen()).toBe(false);
  });
});
