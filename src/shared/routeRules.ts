import { parseRecipientEmails, parseSender } from "./senders";
import type { MessageOrigin, RouteRuleRecord, RouteRuleType } from "./types";

export const ruleTypeLabel: Record<RouteRuleType, string> = {
  domain: "Domain",
  email: "Email",
  sender_name: "Sender name",
  recipient: "To address",
  subject_keyword: "Subject contains",
};

export const normalizeRuleValue = (type: RouteRuleType, value: string): string => {
  let trimmed = value.trim().toLowerCase();
  if (type === "subject_keyword") {
    trimmed = trimmed
      .replace(/^\/\.\*/, "")
      .replace(/\.\*\/$/, "")
      .replace(/^\.\*/, "")
      .replace(/\.\*$/, "")
      .trim();
  }
  if (type === "domain") return trimmed.replace(/^@/, "");
  return trimmed;
};

/** The rule currently claiming this (type, value) routing key, if any. */
export const findRouteRule = (
  rules: readonly RouteRuleRecord[],
  type: RouteRuleType,
  value: string,
): RouteRuleRecord | undefined =>
  rules.find((r) => r.type === type && r.value === normalizeRuleValue(type, value));

export const domainMatches = (domain: string, list: readonly string[]): boolean =>
  list.some((d) => domain === d || domain.endsWith("." + d));

export interface RouteMatchInput {
  senderEmail: string;
  senderDomain: string;
  senderName?: string;
  recipientEmails?: readonly string[];
  subject: string;
}

const newestFirst = (a: RouteRuleRecord, b: RouteRuleRecord): number =>
  b.createdAt - a.createdAt;

const longestThenNewest = (a: RouteRuleRecord, b: RouteRuleRecord): number =>
  b.value.length - a.value.length || newestFirst(a, b);

/**
 * Every rule matching this message, winner first. Deterministic precedence:
 * exact sender email, then sender name (longer match wins), then sender
 * domain (mail.example.com beats example.com), then To/Cc recipient address,
 * then subject keyword. Ties go to the most recently created rule.
 */
export const matchingRouteRules = (
  rules: readonly RouteRuleRecord[],
  input: RouteMatchInput,
): RouteRuleRecord[] => {
  const senderName = (input.senderName ?? "").toLowerCase();
  const recipientEmails = input.recipientEmails ?? [];
  const subject = input.subject.toLowerCase();
  const emails = rules
    .filter((r) => r.type === "email" && r.value && r.value === input.senderEmail)
    .sort(newestFirst);
  const senderNames = rules
    .filter((r) => r.type === "sender_name" && r.value && senderName.includes(r.value))
    .sort(longestThenNewest);
  const domains = rules
    .filter((r) => r.type === "domain" && domainMatches(input.senderDomain, [r.value]))
    .sort(longestThenNewest);
  const recipients = rules
    .filter((r) => r.type === "recipient" && r.value && recipientEmails.includes(r.value))
    .sort(newestFirst);
  const keywords = rules
    .filter((r) => r.type === "subject_keyword" && r.value && subject.includes(r.value))
    .sort(newestFirst);
  return [...emails, ...senderNames, ...domains, ...recipients, ...keywords];
};

export interface RuleMatchable {
  origin: MessageOrigin;
  subject: string;
  author: string;
  recipients?: readonly string[];
  ccList?: readonly string[];
}

export const routeMatchInputFromMessage = (
  msg: Pick<RuleMatchable, "author" | "subject" | "recipients" | "ccList">,
): RouteMatchInput => {
  const sender = parseSender(msg.author);
  return {
    senderEmail: sender.email,
    senderDomain: sender.domain,
    senderName: sender.name,
    recipientEmails: parseRecipientEmails(msg.recipients, msg.ccList),
    subject: msg.subject,
  };
};

/**
 * Whether a message would route through this (type, value) key. Shared by
 * the background reclassify sweep and the SPA's rule-creation match-count
 * preview so the two never drift apart.
 */
export const ruleMatchesMessage = (
  rule: Pick<RouteRuleRecord, "type" | "value">,
  msg: RuleMatchable,
): boolean => {
  if (msg.origin !== "inbox" || !rule.value) return false;
  if (rule.type === "subject_keyword") return msg.subject.toLowerCase().includes(rule.value);
  if (rule.type === "recipient") {
    return parseRecipientEmails(msg.recipients, msg.ccList).includes(rule.value);
  }
  const sender = parseSender(msg.author);
  if (rule.type === "email") return sender.email === rule.value;
  if (rule.type === "sender_name") return sender.name.toLowerCase().includes(rule.value);
  return domainMatches(sender.domain, [rule.value]);
};
