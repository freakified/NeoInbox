import { describe, expect, it } from "vitest";
import {
  findUrlAtOffset,
  htmlToPlainText,
  isRichTextBlank,
  normalizeUrl,
  plainUrlHref,
  sanitizeComposerHtml,
} from "./richText";

describe("sanitizeComposerHtml", () => {
  it("keeps basic formatting and drops everything else", () => {
    expect(
      sanitizeComposerHtml(
        '<b style="color:red">bold</b> <span class="x"><i>it</i></span><script>alert(1)</script><img src=x onerror=alert(1)>',
      ),
    ).toBe("<b>bold</b> <i>it</i>");
  });

  it("keeps only safe links", () => {
    expect(sanitizeComposerHtml('<a href="https://a.com" onclick="x()">a</a>')).toBe(
      '<a href="https://a.com">a</a>',
    );
    expect(sanitizeComposerHtml('<a href="javascript:alert(1)">a</a>')).toBe("a");
  });

  it("keeps bare blockquotes and strips attributes from them", () => {
    expect(sanitizeComposerHtml('<blockquote style="margin:0">quoted</blockquote>')).toBe(
      "<blockquote>quoted</blockquote>",
    );
  });
});

describe("htmlToPlainText", () => {
  it("turns the editor's line divs into lines", () => {
    expect(htmlToPlainText("one<div>two</div><div><br></div><div>four</div>")).toBe(
      "one\ntwo\n\nfour",
    );
  });

  it("bullets and numbers lists", () => {
    expect(htmlToPlainText("Hi<ul><li>a</li><li>b</li></ul><ol><li>x</li><li>y</li></ol>")).toBe(
      "Hi\n• a\n• b\n1. x\n2. y",
    );
  });

  it("spells out links whose text isn't the address", () => {
    expect(htmlToPlainText('see <a href="https://a.com">this</a>')).toBe("see this <https://a.com>");
    expect(htmlToPlainText('<a href="https://a.com">https://a.com</a>')).toBe("https://a.com");
  });
});

describe("isRichTextBlank", () => {
  it("treats leftover breaks as blank but an empty list or quote as content", () => {
    expect(isRichTextBlank("<div><br></div>")).toBe(true);
    expect(isRichTextBlank("<ul><li><br></li></ul>")).toBe(false);
    expect(isRichTextBlank("<blockquote><br></blockquote>")).toBe(false);
  });
});

describe("normalizeUrl", () => {
  it("adds https:// to bare hosts, mailto: to addresses, and keeps schemes", () => {
    expect(normalizeUrl("example.com")).toBe("https://example.com");
    expect(normalizeUrl("a@b.com")).toBe("mailto:a@b.com");
    expect(normalizeUrl("https://example.com/a")).toBe("https://example.com/a");
  });
});

describe("plainUrlHref", () => {
  it("recognizes scheme URLs, mailto URLs, and bare domains", () => {
    expect(plainUrlHref("https://example.com/a?b=1#c")).toBe("https://example.com/a?b=1#c");
    expect(plainUrlHref("http://localhost:3000/test")).toBe("http://localhost:3000/test");
    expect(plainUrlHref("mailto:alice@example.com")).toBe("mailto:alice@example.com");
    expect(plainUrlHref("www.example.com/docs")).toBe("https://www.example.com/docs");
    expect(plainUrlHref("Example.com/path")).toBe("https://Example.com/path");
    expect(plainUrlHref("  https://example.com  ")).toBe("https://example.com");
  });

  it("rejects plain words, version numbers, and sentence joins", () => {
    expect(plainUrlHref("click here")).toBeNull();
    expect(plainUrlHref("hello")).toBeNull();
    expect(plainUrlHref("v1.2")).toBeNull();
    expect(plainUrlHref("Mr.Smith")).toBeNull();
    expect(plainUrlHref("end.Next")).toBeNull();
    expect(plainUrlHref("https://")).toBeNull();
    expect(plainUrlHref("")).toBeNull();
  });
});

describe("findUrlAtOffset", () => {
  it("finds a URL under or at the end of a collapsed caret, stripping outer punctuation", () => {
    const line = "See (https://en.wikipedia.org/wiki/Foo_(bar)).";
    const start = line.indexOf("https://");
    const end = line.indexOf(")).") + 1;
    expect(findUrlAtOffset(line, start + 5)).toEqual({
      start,
      end,
      href: "https://en.wikipedia.org/wiki/Foo_(bar)",
    });
    expect(findUrlAtOffset(line, end)).toEqual({
      start,
      end,
      href: "https://en.wikipedia.org/wiki/Foo_(bar)",
    });
    // Caret after the trailing period is outside the URL.
    expect(findUrlAtOffset(line, line.length)).toBeNull();
  });

  it("returns null on ordinary words or whitespace", () => {
    expect(findUrlAtOffset("hello world", 3)).toBeNull();
    expect(findUrlAtOffset("See https://example.com ", 24)).toBeNull();
  });
});
