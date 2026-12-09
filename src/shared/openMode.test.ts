import { describe, expect, it } from "vitest";
import { isInboxUrl, urlHash } from "./openMode";

const EXPECTED = "moz-extension://1234-5678/inbox.html";

describe("isInboxUrl", () => {
  it("matches plain and hash-routed inbox URLs", () => {
    expect(isInboxUrl(EXPECTED, EXPECTED)).toBe(true);
    expect(isInboxUrl(`${EXPECTED}#inbox`, EXPECTED)).toBe(true);
    expect(isInboxUrl(`${EXPECTED}#snoozed`, EXPECTED)).toBe(true);
    expect(isInboxUrl(`${EXPECTED}#bundle/travel`, EXPECTED)).toBe(true);
    expect(isInboxUrl(`${EXPECTED}#search/flight%20confirmation`, EXPECTED)).toBe(true);
    expect(isInboxUrl(`${EXPECTED}?foo=1#done`, EXPECTED)).toBe(true);
  });

  it("rejects unrelated, different-extension, or missing URLs", () => {
    expect(isInboxUrl(undefined, EXPECTED)).toBe(false);
    expect(isInboxUrl("", EXPECTED)).toBe(false);
    expect(isInboxUrl("https://example.com/inbox.html", EXPECTED)).toBe(false);
    expect(isInboxUrl("moz-extension://other-id/inbox.html", EXPECTED)).toBe(false);
    expect(isInboxUrl(`${EXPECTED}.bak`, EXPECTED)).toBe(false);
    expect(isInboxUrl("moz-extension://1234-5678/other.html#inbox", EXPECTED)).toBe(false);
  });
});

describe("urlHash", () => {
  it("extracts the hash fragment when present", () => {
    expect(urlHash(undefined)).toBe("");
    expect(urlHash(EXPECTED)).toBe("");
    expect(urlHash(`${EXPECTED}#snoozed`)).toBe("#snoozed");
    expect(urlHash(`${EXPECTED}#bundle/travel`)).toBe("#bundle/travel");
    expect(urlHash(`${EXPECTED}?a=1#search/foo`)).toBe("#search/foo");
  });
});
