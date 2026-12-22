import Dexie from "dexie";
import { db } from "./db";
import { cleanMessageId } from "../shared/threading";
import type { MessageOrigin, RawMessage, TripMembershipRecord } from "../shared/types";

/**
 * What the SPA holds in memory. The inbox (capped by the scan window) and
 * drafts load whole. Sent and Done only grow — every sweep adds to Done — so
 * they load newest-first a page at a time, plus whatever older Done mail a
 * trip still shows. Done, Sent and bundle views page in the rest on request.
 */
export const HISTORY_PAGE = 1500;

export const isHistory = (m: { origin: MessageOrigin }): boolean =>
  m.origin === "sent" || m.origin === "done";

const allOf = (origin: MessageOrigin): Promise<RawMessage[]> =>
  db.messages
    .where("[origin+date]")
    .between([origin, Dexie.minKey], [origin, Dexie.maxKey])
    .toArray();

/** Every cached inbox row, for a reload after the inbox import. */
export const loadInbox = (): Promise<RawMessage[]> => allOf("inbox");

/**
 * The newest page of Sent and of Done dated at or before `before`.
 * `historyFrom` is the date every Sent and Done row from then on is loaded
 * by: the later of the two pages' oldest rows, counting only a page that came
 * back full (a short page reached the end). 0 means nothing older is left.
 * The bound is inclusive, so rows sharing the boundary millisecond are read
 * again rather than skipped; callers merge by id.
 */
export const loadHistoryPage = async (
  before?: number,
): Promise<{ rows: RawMessage[]; historyFrom: number }> => {
  const pages = await Promise.all(
    (["sent", "done"] as const).map((origin) =>
      db.messages
        .where("[origin+date]")
        .between([origin, Dexie.minKey], [origin, before ?? Dexie.maxKey], true, true)
        .reverse()
        .limit(HISTORY_PAGE)
        .toArray(),
    ),
  );
  let historyFrom = 0;
  for (const page of pages) {
    if (page.length === HISTORY_PAGE) historyFrom = Math.max(historyFrom, page.at(-1)!.date);
  }
  return { rows: pages.flat(), historyFrom };
};

/**
 * The cached rows behind these trip memberships, however old: a past trip is
 * all Done mail, and a trip with no loaded mail would not render at all.
 */
export const loadTripMembers = async (
  memberships: readonly TripMembershipRecord[],
): Promise<RawMessage[]> => {
  // Membership keys are pinKeyOf: a Message-ID, or a row key for the odd
  // message without one. Look them up both ways.
  const keys = memberships.filter((m) => m.tripId).map((m) => m.key);
  if (!keys.length) return [];
  const [byHeader, byKey] = await Promise.all([
    db.messages.where("headerMessageId").anyOf(keys).toArray(),
    db.messages.bulkGet(keys),
  ]);
  const rows = new Map<string, RawMessage>();
  for (const m of [...byHeader, ...byKey]) if (m) rows.set(m.key, m);
  return [...rows.values()];
};

const MAX_ANCESTOR_HOPS = 5;

/**
 * Archived or sent ancestors that active inbox/draft mail replies to, even
 * when they sit older than the loaded history page. Walks a few hops so a
 * reply whose References header omits an earlier message still recovers the
 * root once its immediate parent is loaded.
 */
export const loadReferencedHistory = async (
  seeds: readonly RawMessage[],
  loaded: readonly RawMessage[],
): Promise<RawMessage[]> => {
  const known = new Set<string>();
  for (const m of loaded) {
    const id = cleanMessageId(m.headerMessageId);
    if (id) known.add(`${m.accountId}\0${id}`);
  }

  const found = new Map<string, RawMessage>();
  let frontier = seeds;
  for (let hop = 0; hop < MAX_ANCESTOR_HOPS && frontier.length; hop++) {
    const missingById = new Map<string, Set<string>>();
    for (const m of frontier) {
      for (const ref of [...(m.references ?? []), ...(m.inReplyTo ?? [])]) {
        const id = cleanMessageId(ref);
        if (!id) continue;
        const scoped = `${m.accountId}\0${id}`;
        if (known.has(scoped)) continue;
        known.add(scoped);
        const accounts = missingById.get(id) ?? new Set<string>();
        accounts.add(m.accountId);
        missingById.set(id, accounts);
      }
    }
    if (!missingById.size) break;

    const variants: string[] = [];
    for (const id of missingById.keys()) variants.push(id, `<${id}>`);

    const rows = (
      await db.messages.where("headerMessageId").anyOfIgnoreCase(variants).toArray()
    ).filter((m) => {
      if (!isHistory(m) || found.has(m.key)) return false;
      const id = cleanMessageId(m.headerMessageId);
      return !!id && !!missingById.get(id)?.has(m.accountId);
    });

    for (const row of rows) {
      found.set(row.key, row);
      const id = cleanMessageId(row.headerMessageId);
      if (id) known.add(`${row.accountId}\0${id}`);
    }
    frontier = rows;
  }

  return [...found.values()];
};

/** Everything the SPA starts with: see the comment on HISTORY_PAGE. */
export const loadStartupMessages = async (
  memberships: readonly TripMembershipRecord[],
): Promise<{ rows: RawMessage[]; historyFrom: number }> => {
  const [inbox, drafts, history] = await Promise.all([
    allOf("inbox"),
    allOf("draft"),
    loadHistoryPage(),
  ]);
  const base = [...inbox, ...drafts, ...history.rows];
  if (!history.historyFrom) return { rows: base, historyFrom: 0 };
  const [members, ancestors] = await Promise.all([
    loadTripMembers(memberships),
    loadReferencedHistory([...inbox, ...drafts], base),
  ]);
  return { rows: [...base, ...members, ...ancestors], historyFrom: history.historyFrom };
};
