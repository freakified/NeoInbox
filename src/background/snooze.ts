import { db } from "../store/db";
import { log } from "../shared/log";
import type { MessageKey } from "../shared/messageKey";
import type { RawMessage, SnoozeRecord, SnoozeWakeAt } from "../shared/types";
import {
  archiveFolderIdsForAccount,
  findByHeaderMessageIdInFolder,
} from "./archiveFolders";
import {
  applyMessageDetails,
  classifyMessage,
  doneMessage,
  loadMessageBody,
} from "./ingest";
import { applyClassification } from "../classifier/version";
import { pinKeyOf } from "../shared/pinKey";
import {
  applyLocalState,
  clearResurfaced,
  invalidateSnoozeIndex,
  setResurfaced,
} from "./localState";
import { headerToRawMessage } from "./messageMap";
import { broadcast } from "./port";

const ALARM_PREFIX = "neoinbox-snooze-";

type MessageListLike = { messages?: messenger.messages.MessageHeader[] };

export const snoozeAlarmName = (messageKey: MessageKey): string =>
  `${ALARM_PREFIX}${messageKey}`;

/**
 * Snoozing archives the message for real, but its inbox row stays cached
 * under its inbox key, flagged snoozed, so Snoozed can list it and the wake
 * knows what to put back.
 */
export const snoozeMessage = async (messageKey: MessageKey, wakeAt: SnoozeWakeAt): Promise<void> => {
  const row = await db.messages.get(messageKey);
  if (!row) throw new Error("Snoozed message is not cached");

  const record: SnoozeRecord = {
    messageKey,
    wakeAt,
    originFolderId: row.folderId,
    originAccountId: row.accountId,
    headerMessageId: row.headerMessageId,
  };
  await db.snoozes.put(record);
  invalidateSnoozeIndex();
  await clearResurfaced(pinKeyOf(row));

  try {
    const archived = await doneMessage(messageKey);
    if (archived) {
      record.archivedTbId = archived.id;
      record.archivedFolderId = archived.folderId;
      await db.snoozes.put(record);
      invalidateSnoozeIndex();
    }
  } catch (e) {
    log.warn("snooze", "archive failed; rolling back snooze record", {
      messageKey,
      e: String(e),
    });
    await db.snoozes.delete(messageKey);
    invalidateSnoozeIndex();
    throw e;
  }

  if (wakeAt !== null) {
    await messenger.alarms.create(snoozeAlarmName(messageKey), { when: wakeAt });
  } else {
    await messenger.alarms.clear(snoozeAlarmName(messageKey));
  }
}

export type WakeReason = "alarm" | "unsnooze" | "reply";

const inFlightWakes = new Set<MessageKey>();

/**
 * Bring a snoozed message back to the inbox: untag, move to its origin
 * folder, refresh the cache, and notify the UI. `reason` controls where the
 * thread lands in the stream: an alarm wake resurfaces it at its wake time;
 * a manual unsnooze takes the snooze back, so the thread returns to its own
 * date; and a reply wake keeps natural date order too, because the new reply
 * already carries the thread.
 */
export const wakeSnoozedMessage = async (
  messageKey: MessageKey,
  reason: WakeReason,
): Promise<void> => {
  if (inFlightWakes.has(messageKey)) return;
  inFlightWakes.add(messageKey);
  try {
    const record = await db.snoozes.get(messageKey);
    if (!record) {
      await messenger.alarms.clear(snoozeAlarmName(messageKey));
      return;
    }

    const archived = await findSnoozedMessage(record);
    let restoredHeader: messenger.messages.MessageHeader | undefined;

    if (archived) {
      if (record.originFolderId) {
        // Let move errors propagate without dropping db.snoozes: an offline or
        // mid-startup wake must stay snoozed so the sweep retries it, and a
        // manual unsnooze needs the error to roll back its optimistic UI.
        const moved = (await messenger.messages.move(
          [archived.id],
          record.originFolderId as unknown as messenger.folders.MailFolderId,
        )) as MessageListLike | undefined;
        // Never fall back to `archived`: on Gmail it still resolves in All Mail,
        // and caching it as "inbox" leaves a row Done can't archive.
        restoredHeader =
          moved?.messages?.[0] ??
          (await findByHeaderMessageIdInFolder(
            record.originFolderId,
            record.headerMessageId,
          ));
      } else {
        restoredHeader = archived;
      }
    } else if (record.originFolderId && record.headerMessageId) {
      // Already moved back to the inbox (e.g. from another client or a
      // previous move that settled asynchronously).
      restoredHeader = await findByHeaderMessageIdInFolder(
        record.originFolderId,
        record.headerMessageId,
      );
    }

    await messenger.alarms.clear(snoozeAlarmName(messageKey));
    await db.snoozes.delete(messageKey);
    invalidateSnoozeIndex();

    if (!restoredHeader) {
      if (archived) {
        // The move succeeded on the server, but IMAP hasn't surfaced the inbox
        // copy yet. Record the wake position so onMoved/sync lands it on top.
        if (reason === "alarm" && record.wakeAt !== null) {
          await setResurfaced(record.headerMessageId || messageKey, record.wakeAt, true);
        }
        return;
      }
      await db.messages.delete(messageKey);
      broadcast({ type: "delta", removedKeys: [messageKey] });
      return;
    }

    const raw = headerToRawMessage(restoredHeader, "inbox");
    const body = await loadMessageBody(raw.tbId);
    applyClassification(raw, await classifyMessage(restoredHeader, body));
    if (reason === "alarm" && record.wakeAt !== null) {
      await setResurfaced(pinKeyOf(raw), record.wakeAt, true);
    }
    await applyLocalState(raw);
    await applyMessageDetails(raw, undefined, body);
    // Back in its origin folder, the message normally gets its old key
    // back and the put below simply replaces the snoozed row.
    if (messageKey !== raw.key) {
      await db.messages.delete(messageKey);
      broadcast({ type: "delta", removedKeys: [messageKey] });
    }
    await removeCachedSnoozedCopies(raw);
    await db.messages.put(raw);
    broadcast({ type: "delta", added: [raw] });
  } finally {
    inFlightWakes.delete(messageKey);
  }
}

export const handleSnoozeAlarm = async (alarmName: string): Promise<void> => {
  if (!alarmName.startsWith(ALARM_PREFIX)) return;
  await wakeSnoozedMessage(alarmName.slice(ALARM_PREFIX.length), "alarm");
}

let reconcilePromise: Promise<void> | null = null;

/**
 * Wakes any overdue snoozes and refreshes alarms for future ones.
 *
 * Called on startup, on a 1-minute sweep, and whenever the UI connects:
 * Thunderbird alarms are in-memory (lost on restart) and their underlying
 * nsITimer pauses across OS sleep, so refreshing `{ when }` re-anchors future
 * alarms to wall-clock time while overdue ones wake immediately. Each snooze
 * is isolated in its own try/catch so one transient failure never blocks the
 * rest.
 */
export const reconcileSnoozeAlarms = (): Promise<void> => {
  reconcilePromise ??= (async () => {
    const now = Date.now();
    const snoozes = await db.snoozes.toArray();
    for (const snooze of snoozes) {
      if (snooze.wakeAt === null) continue;
      try {
        if (snooze.wakeAt <= now) {
          await wakeSnoozedMessage(snooze.messageKey, "alarm");
        } else {
          await messenger.alarms.create(snoozeAlarmName(snooze.messageKey), {
            when: snooze.wakeAt,
          });
        }
      } catch (e) {
        log.warn("snooze", "reconcile snooze failed", {
          messageKey: snooze.messageKey,
          e: String(e),
        });
      }
    }
  })().finally(() => {
    reconcilePromise = null;
  });
  return reconcilePromise;
};

const normalizeMid = (id: string | undefined): string =>
  (id ?? "").replace(/[<>]/g, "").trim().toLowerCase();

const messageIdChain = (m: RawMessage): string[] =>
  [m.headerMessageId, ...(m.references ?? []), ...(m.inReplyTo ?? [])]
    .map(normalizeMid)
    .filter(Boolean);

/**
 * Gmail-style early wake: a new message arriving in a snoozed conversation
 * cancels the snooze and returns the thread to the inbox immediately.
 */
export const wakeSnoozesForNewMail = async (
  added: readonly RawMessage[],
): Promise<void> => {
  const records = await db.snoozes.toArray();
  if (!records.length) return;

  const newIdsByAccount = new Map<string, Set<string>>();
  for (const m of added) {
    if (m.origin !== "inbox") continue;
    const set = newIdsByAccount.get(m.accountId) ?? new Set<string>();
    for (const id of messageIdChain(m)) set.add(id);
    newIdsByAccount.set(m.accountId, set);
  }
  if (!newIdsByAccount.size) return;

  for (const record of records) {
    const newIds = newIdsByAccount.get(record.originAccountId);
    if (!newIds) continue;
    const cached = await db.messages.get(record.messageKey);
    const recordIds = cached
      ? messageIdChain(cached)
      : [normalizeMid(record.headerMessageId)];
    if (!recordIds.some((id) => id && newIds.has(id))) continue;
    try {
      await wakeSnoozedMessage(record.messageKey, "reply");
    } catch (e) {
      log.warn("snooze", "wake on reply failed", {
        messageKey: record.messageKey,
        e: String(e),
      });
    }
  }
}

const removeCachedSnoozedCopies = async (raw: RawMessage): Promise<void> => {
  if (!raw.headerMessageId) return;
  const staleKeys = (await db.messages.where("headerMessageId").equals(raw.headerMessageId).toArray())
    .filter((m) => m.key !== raw.key && m.snoozed)
    .map((m) => m.key);
  if (!staleKeys.length) return;
  await db.messages.bulkDelete(staleKeys);
  broadcast({ type: "delta", removedKeys: staleKeys });
}

/**
 * Finds the snoozed message so it can be moved back.
 *
 * Snoozing records where it parked the message, so the common path is a single
 * `messages.get` on a known id, verified by Message-ID in case Thunderbird
 * remapped it (any restart does). Otherwise it searches — the recorded folder
 * first, then each archive folder — by folder-scoped query, never enumeration.
 */
const findSnoozedMessage = async (
  record: SnoozeRecord,
): Promise<messenger.messages.MessageHeader | undefined> => {
  const { headerMessageId } = record;
  if (!headerMessageId) return undefined;

  if (record.archivedTbId !== undefined) {
    try {
      const header = await messenger.messages.get(record.archivedTbId);
      if (header.headerMessageId === headerMessageId) return header;
      log.debug("snooze", "recorded archive id points elsewhere; searching", {
        messageKey: record.messageKey,
        archivedTbId: record.archivedTbId,
      });
    } catch {
      /* id no longer resolves; fall through to the search */
    }
  }

  if (record.archivedFolderId) {
    const found = await findByHeaderMessageIdInFolder(
      record.archivedFolderId,
      headerMessageId,
    );
    if (found) return found;
  }

  for (const folderId of await archiveFolderIdsForAccount(record.originAccountId)) {
    const found = await findByHeaderMessageIdInFolder(folderId, headerMessageId);
    if (found) return found;
  }
  return undefined;
}
