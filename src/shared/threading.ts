import type { MessageKey } from "./messageKey";
import type { MessageOrigin, RawMessage, Thread } from "./types";

export function normalizeSubject(subject: string): string {
  let s = subject.trim();
  for (let i = 0; i < 8; i++) {
    const stripped = s.replace(/^\s*(re|fwd?)\s*:\s*/i, "");
    if (stripped === s) break;
    s = stripped;
  }
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

function extractEmail(addr: string): string {
  const m = addr.match(/<([^>]+)>/);
  return (m?.[1] ?? addr).trim().toLowerCase();
}

function displayName(addr: string): string {
  const m = addr.match(/^"?([^"<]+)"?\s*</);
  const name = m?.[1]?.trim() ?? addr.replace(/<[^>]+>/g, "").trim();
  return name || addr;
}

export const cleanMessageId = (id: string | undefined): string => {
  return (id ?? "").replace(/[<>]/g, "").trim().toLowerCase();
}

const participantEmails = (
  msg: RawMessage,
  myEmails: ReadonlySet<string>,
): Set<string> => {
  const emails = [msg.author, ...msg.recipients]
    .map(extractEmail)
    .filter((email) => email && !myEmails.has(email));
  return new Set(emails);
}

const subjectParticipantKey = (
  accountId: string,
  subject: string,
  email: string,
): string => {
  return `${accountId}\0subject\0${subject}\0participant\0${email}`;
}

type FallbackAnchor = {
  node: string;
  date: number;
};

class DisjointSet {
  private parents = new Map<string, string>();

  add(value: string): void {
    if (!this.parents.has(value)) this.parents.set(value, value);
  }

  find(value: string): string {
    this.add(value);
    const parent = this.parents.get(value);
    if (!parent || parent === value) return value;
    const root = this.find(parent);
    this.parents.set(value, root);
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parents.set(rootB, rootA);
  }
}

function makeParticipantsLabel(
  msgs: RawMessage[],
  myEmails: ReadonlySet<string>,
): string {
  const others: string[] = [];
  const seen = new Set<string>();
  let meSeen = false;
  for (const m of msgs) {
    const email = extractEmail(m.author);
    if (myEmails.has(email)) { meSeen = true; continue; }
    if (seen.has(email)) continue;
    seen.add(email);
    others.push(displayName(m.author));
  }
  const parts: string[] = [];
  if (others.length <= 3) {
    parts.push(...others);
  } else if (others[0] && others[1]) {
    parts.push(others[0], others[1], `+${others.length - 2}`);
  }
  if (meSeen) parts.push("me");
  if (parts.length === 0) return "(unknown)";
  const label = parts.join(", ");
  return msgs.length > 1 ? `${label} (${msgs.length})` : label;
}

function threadCategory(msgs: RawMessage[]): RawMessage["category"] {
  // Active inbox mail decides the thread's bundle: archived rows aren't
  // reclassified on rule or version changes, so an older done root must not
  // drag a resurfaced thread back into a stale bundle.
  const inbox = msgs.filter((m) => m.origin === "inbox");
  if (inbox.length) return inbox.find((m) => m.category)?.category ?? null;
  return msgs.find((m) => m.origin === "done" && m.category)?.category ?? null;
}

const messageSortDate = (msg: RawMessage): number =>
  msg.origin === "inbox" ? msg.resurfacedAt ?? msg.date : msg.date;

// Named for its earliest message, whatever its origin, so a conversation has
// the same id in every view. Ids still change as threading learns more (older
// mail loads, a header-only row gains its References, two halves merge), so
// UI state holds on to a ThreadRef rather than a bare id.
const stableThreadId = (
  msgs: readonly RawMessage[],
  messageNodes: ReadonlyMap<MessageKey, string>,
): string => {
  const [first] = [...msgs].sort((a, b) => a.date - b.date || a.key.localeCompare(b.key));
  return first ? messageNodes.get(first.key) ?? first.key : "";
}

/** A conversation as UI state remembers it: its id then, and its messages. */
export interface ThreadRef {
  id: string;
  keys: readonly MessageKey[];
}

export const threadRef = (thread: Thread): ThreadRef => ({
  id: thread.id,
  keys: thread.messages.map((m) => m.key),
});

/** Whether `thread` is the remembered one, under its old id or a new one. */
export const isSameThread = (thread: Thread, ref: ThreadRef): boolean =>
  thread.id === ref.id || thread.messages.some((m) => ref.keys.includes(m.key));

/** The remembered conversation in `threads`: by id, else by any of its messages. */
export const resolveThread = <T extends Thread>(
  threads: readonly T[],
  ref: ThreadRef,
): T | undefined =>
  threads.find((t) => t.id === ref.id) ?? threads.find((t) => isSameThread(t, ref));

/**
 * Mail you sent that came back to you — a CC to yourself, a forward from
 * another account, a list echoing your post — is one message in two folders,
 * Sent and Inbox, under one Message-ID. Show it once, as the received copy:
 * that's the row pin, snooze and done act on.
 */
const withoutSentEchoes = (msgs: RawMessage[]): RawMessage[] => {
  const received = new Set(
    msgs
      .filter((m) => m.origin === "inbox" || m.origin === "done")
      .map((m) => cleanMessageId(m.headerMessageId))
      .filter(Boolean),
  );
  if (!received.size) return msgs;
  return msgs.filter(
    (m) =>
      (m.origin !== "sent" && m.origin !== "draft") ||
      !received.has(cleanMessageId(m.headerMessageId)),
  );
};

export function buildThreads(
  messages: readonly RawMessage[],
  myEmails: ReadonlySet<string>,
  anchorOrigins: ReadonlySet<MessageOrigin> = new Set(["inbox"]),
): Thread[] {
  const separator = "\0";
  const ids = new DisjointSet();
  const messageNodes = new Map<MessageKey, string>();
  const anchorNodesBySubjectParticipant = new Map<string, FallbackAnchor[]>();

  for (const m of messages) {
    const selfId = cleanMessageId(m.headerMessageId);
    const selfNode = selfId
      ? `${m.accountId}${separator}msg${separator}${selfId}`
      : `${m.accountId}${separator}local${separator}${m.key}`;
    messageNodes.set(m.key, selfNode);
    ids.add(selfNode);

    const relatedIds = [...(m.references ?? []), ...(m.inReplyTo ?? [])]
      .map(cleanMessageId)
      .filter(Boolean);
    for (const relatedId of relatedIds) {
      ids.union(selfNode, `${m.accountId}${separator}msg${separator}${relatedId}`);
    }

    if (anchorOrigins.has(m.origin)) {
      const subject = normalizeSubject(m.subject);
      if (!subject) continue;
      for (const email of participantEmails(m, myEmails)) {
        const key = subjectParticipantKey(m.accountId, subject, email);
        const anchors = anchorNodesBySubjectParticipant.get(key) ?? [];
        anchors.push({ node: selfNode, date: m.date });
        anchorNodesBySubjectParticipant.set(key, anchors);
      }
    }
  }

  for (const m of messages) {
    if (anchorOrigins.has(m.origin)) continue;
    if (m.origin !== "sent" && m.origin !== "draft") continue;
    const subject = normalizeSubject(m.subject);
    if (!subject) continue;
    const selfNode = messageNodes.get(m.key);
    if (!selfNode) continue;
    const candidates = new Map<string, FallbackAnchor>();
    for (const email of participantEmails(m, myEmails)) {
      const key = subjectParticipantKey(m.accountId, subject, email);
      const anchors = anchorNodesBySubjectParticipant.get(key);
      if (!anchors) continue;
      for (const anchor of anchors) candidates.set(anchor.node, anchor);
    }
    const best = [...candidates.values()].sort((a, b) => {
      const aAfter = a.date > m.date;
      const bAfter = b.date > m.date;
      if (aAfter !== bAfter) return aAfter ? 1 : -1;
      return Math.abs(a.date - m.date) - Math.abs(b.date - m.date);
    })[0];
    if (best) {
      ids.union(selfNode, best.node);
    }
  }

  const byKey = new Map<string, RawMessage[]>();
  for (const m of messages) {
    const node = messageNodes.get(m.key) ?? `${m.accountId}${separator}local${separator}${m.key}`;
    const key = ids.find(node);
    const arr = byKey.get(key) ?? [];
    arr.push(m);
    byKey.set(key, arr);
  }

  const threads: Thread[] = [];
  for (const [key, grouped] of byKey) {
    if (!grouped.some((m) => anchorOrigins.has(m.origin))) continue;
    const msgs = withoutSentEchoes(grouped);
    msgs.sort((a, b) => a.date - b.date);
    const latest = msgs[msgs.length - 1];
    if (!latest) continue;
    const latestDate = msgs.reduce((max, msg) => Math.max(max, messageSortDate(msg)), 0);
    const resurfacedAt = msgs.reduce(
      (max, msg) =>
        msg.origin === "inbox" && msg.resurfacedAt !== undefined
          ? Math.max(max, msg.resurfacedAt)
          : max,
      0,
    );
    threads.push({
      id: stableThreadId(msgs, messageNodes) || key,
      subject: latest.subject || "(no subject)",
      messages: msgs,
      participantsLabel: makeParticipantsLabel(msgs, myEmails),
      latestDate,
      unreadCount: msgs.filter((m) => !m.read && anchorOrigins.has(m.origin)).length,
      pinned: msgs.some((m) => m.pinned),
      category: threadCategory(msgs),
      accountId: latest.accountId,
      hasMe: msgs.some((m) => myEmails.has(extractEmail(m.author))),
      resurfacedAt: resurfacedAt > 0 && resurfacedAt >= latestDate ? resurfacedAt : undefined,
      snoozeExpired: msgs.some(
        (m) => m.origin === "inbox" && m.snoozeExpired && m.resurfacedAt === resurfacedAt,
      ),
    });
  }

  threads.sort((a, b) => b.latestDate - a.latestDate);
  return threads;
}
