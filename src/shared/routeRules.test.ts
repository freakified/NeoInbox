import { describe, expect, it } from "vitest";
import { extractFeatures } from "../classifier/features";
import {
  matchingRouteRules,
  normalizeRuleValue,
  routeMatchInputFromMessage,
  ruleMatchesMessage,
} from "./routeRules";
import { parseRecipientEmails } from "./senders";
import type { RouteRuleRecord, RouteRuleType } from "./types";

const makeRule = (
  id: string,
  type: RouteRuleType,
  value: string,
  target = "updates",
  createdAt = 1000,
): RouteRuleRecord => ({
  id,
  type,
  value: normalizeRuleValue(type, value),
  target,
  createdAt,
});

describe("parseRecipientEmails", () => {
  it("extracts lowercased, deduplicated addresses from To and Cc", () => {
    expect(
      parseRecipientEmails(
        ["Dan <Dan+Receipts@Example.com>", "billing@example.com, team@example.com"],
        ["dan+receipts@example.com", "CC User <cc@example.com>"],
      ),
    ).toEqual([
      "dan+receipts@example.com",
      "billing@example.com",
      "team@example.com",
      "cc@example.com",
    ]);
  });
});

describe("routeRules matching and precedence", () => {
  it("matches sender_name as a case-insensitive substring and prefers longer matches", () => {
    const rules = [
      makeRule("short", "sender_name", "Stripe", "finance", 2000),
      makeRule("long", "sender_name", "Acme via Stripe", "purchases", 1000),
    ];
    const input = routeMatchInputFromMessage({
      author: "Acme via Stripe <receipts@stripe.com>",
      subject: "Your receipt",
      recipients: ["you@example.com"],
    });
    expect(matchingRouteRules(rules, input).map((r) => r.id)).toEqual(["long", "short"]);
  });

  it("matches recipient against both To and Cc addresses", () => {
    const toRule = makeRule("to", "recipient", "You+News@Example.com", "updates", 1000);
    const ccRule = makeRule("cc", "recipient", "team@example.com", "forums", 2000);

    const msg = {
      origin: "inbox" as const,
      author: "Alice <alice@other.org>",
      subject: "Weekly update",
      recipients: ["You <you+news@example.com>"],
      ccList: ["Team <team@example.com>"],
    };

    expect(ruleMatchesMessage(toRule, msg)).toBe(true);
    expect(ruleMatchesMessage(ccRule, msg)).toBe(true);
    expect(matchingRouteRules([toRule, ccRule], routeMatchInputFromMessage(msg)).map((r) => r.id)).toEqual([
      "cc",
      "to",
    ]);
  });

  it("applies deterministic precedence: email > sender_name > domain > recipient > subject_keyword", () => {
    const rules = [
      makeRule("subj", "subject_keyword", "digest", "promos", 5000),
      makeRule("rcpt", "recipient", "you+reading@example.com", "forums", 4000),
      makeRule("dom", "domain", "substack.com", "updates", 3000),
      makeRule("name", "sender_name", "Stratechery", "personal", 2000),
      makeRule("email", "email", "no-reply@substack.com", "finance", 1000),
    ];

    const input = routeMatchInputFromMessage({
      author: "Stratechery <no-reply@substack.com>",
      subject: "Weekly Digest",
      recipients: ["you+reading@example.com"],
    });

    expect(matchingRouteRules(rules, input).map((r) => r.id)).toEqual([
      "email",
      "name",
      "dom",
      "rcpt",
      "subj",
    ]);
  });

  it("keeps ruleMatchesMessage consistent with inbox-only filtering", () => {
    const nameRule = makeRule("n", "sender_name", "stratechery");
    const rcptRule = makeRule("r", "recipient", "you+tag@example.com");

    const inboxMsg = {
      origin: "inbox" as const,
      author: "Stratechery <no-reply@substack.com>",
      subject: "Hello",
      recipients: ["you+tag@example.com"],
      ccList: [],
    };
    const sentMsg = { ...inboxMsg, origin: "sent" as const };

    expect(ruleMatchesMessage(nameRule, inboxMsg)).toBe(true);
    expect(ruleMatchesMessage(rcptRule, inboxMsg)).toBe(true);
    expect(ruleMatchesMessage(nameRule, sentMsg)).toBe(false);
    expect(ruleMatchesMessage(rcptRule, sentMsg)).toBe(false);
  });

  it("matches against classifier Features extracted from a MessageHeader", () => {
    const features = extractFeatures(
      {
        author: "Stratechery <no-reply@substack.com>",
        subject: "Daily Update",
        recipients: ["Dan <dan+reading@example.com>"],
        ccList: ["archive@example.com"],
      },
      {},
    );

    const rules = [
      makeRule("rcpt", "recipient", "dan+reading@example.com", "updates"),
      makeRule("name", "sender_name", "stratechery", "personal"),
    ];

    expect(matchingRouteRules(rules, features).map((r) => r.id)).toEqual(["name", "rcpt"]);
  });
});
