import { beforeEach, describe, expect, it, vi } from "vitest";
import { focusedRow, keepFocusAfterRowRemoval, moveRowFocus, rowHeaders } from "./rowNavigation";

const renderRows = (count: number) => {
  document.body.replaceChildren(
    ...Array.from({ length: count }, (_, i) => {
      const row = document.createElement("div");
      row.setAttribute("data-row-header", "");
      row.tabIndex = 0;
      row.id = `row${i}`;
      // The nested button stands in for the row's hover action strip.
      const btn = document.createElement("button");
      btn.id = `child${i}`;
      btn.textContent = `row ${i}`;
      row.append(btn);
      return row;
    }),
  );
};

beforeEach(() => {
  document.body.replaceChildren();
  // jsdom has no layout, so scrollIntoView is not implemented.
  Element.prototype.scrollIntoView = vi.fn();
});

describe("moveRowFocus", () => {
  it("enters the list at the top when nothing is focused", () => {
    renderRows(3);
    expect(moveRowFocus(1)).toBe(true);
    expect(document.activeElement?.id).toBe("row0");
  });

  it("enters at the bottom when moving backwards from nothing", () => {
    renderRows(3);
    expect(moveRowFocus(-1)).toBe(true);
    expect(document.activeElement?.id).toBe("row2");
  });

  it("steps forwards and backwards", () => {
    renderRows(3);
    moveRowFocus(1);
    moveRowFocus(1);
    expect(document.activeElement?.id).toBe("row1");
    moveRowFocus(-1);
    expect(document.activeElement?.id).toBe("row0");
  });

  it("clamps at both ends rather than wrapping", () => {
    renderRows(2);
    moveRowFocus(1);
    moveRowFocus(-1);
    expect(document.activeElement?.id).toBe("row0");
    moveRowFocus(1);
    moveRowFocus(1);
    moveRowFocus(1);
    expect(document.activeElement?.id).toBe("row1");
  });

  it("reports no movement when the list is empty", () => {
    expect(moveRowFocus(1)).toBe(false);
  });

  it("resolves the row from a control beside its header", () => {
    const outer = document.createElement("div");
    outer.setAttribute("data-row", "");
    outer.id = "outer";
    const outerToggle = document.createElement("button");
    outerToggle.setAttribute("data-row-header", "");
    outerToggle.id = "outerToggle";
    const inner = document.createElement("div");
    inner.setAttribute("data-row", "");
    const innerToggle = document.createElement("button");
    innerToggle.setAttribute("data-row-header", "");
    innerToggle.id = "innerToggle";
    const strip = document.createElement("button");
    strip.id = "strip";
    inner.append(innerToggle, strip);
    outer.append(outerToggle, inner);
    document.body.replaceChildren(outer);
    document.querySelector<HTMLElement>("#strip")!.focus();
    expect(focusedRow()?.id).toBe("innerToggle");
  });

  it("resolves the row from a focused descendant", () => {
    renderRows(2);
    document.querySelector<HTMLElement>("#child1")!.focus();
    expect(focusedRow()?.id).toBe("row1");
  });
});

describe("keepFocusAfterRowRemoval", () => {
  it("lands on the row that takes the removed row's place", async () => {
    renderRows(3);
    moveRowFocus(1);
    moveRowFocus(1); // row1

    keepFocusAfterRowRemoval();
    document.querySelector("#row1")!.remove();
    await new Promise(requestAnimationFrame);

    expect(document.activeElement?.id).toBe("row2");
  });

  it("falls back to the last row when the removed row was last", async () => {
    renderRows(2);
    moveRowFocus(-1); // row1

    keepFocusAfterRowRemoval();
    document.querySelector("#row1")!.remove();
    await new Promise(requestAnimationFrame);

    expect(document.activeElement?.id).toBe("row0");
  });

  it("does nothing when the list empties out", async () => {
    renderRows(1);
    moveRowFocus(1);

    keepFocusAfterRowRemoval();
    document.body.replaceChildren();
    await new Promise(requestAnimationFrame);

    expect(rowHeaders()).toHaveLength(0);
  });
});
