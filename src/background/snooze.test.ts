import { afterEach, describe, expect, it } from "vitest";
import { boot, type Booted } from "../test/boot";
import { many, personalMail, shapes } from "../test/fixtures";
import { settle } from "../test/fakeMessenger";

let app: Booted | undefined;
afterEach(async () => {
  await app?.db.delete();
  app = undefined;
});

const firstThreadSubject = (a: Booted): string | undefined => {
  const st = a.store();
  const item = a.deriveStream(st.messagesByKey, new Set()).sections[0]?.items[0];
  return item?.type === "thread" ? item.thread.subject : undefined;
};

describe("snooze wake", () => {
  it("keeps a woken thread at its wake time after Thunderbird renumbers it", async () => {
    app = await boot(shapes.standard(many(5, personalMail)));
    await app.store().init();
    await app.backfill.runBackfill();
    await settle();

    const oldest = Object.values(app.store().messagesByKey).sort((a, b) => a.date - b.date)[0]!;
    const wakeAt = Date.now() - 1_000;
    app.store().snoozeThread([oldest.key], wakeAt);
    await settle();

    const { wakeSnoozedMessage } = await import("./snooze");
    await wakeSnoozedMessage(oldest.key, "alarm");
    await settle();
    expect(firstThreadSubject(app)).toBe(oldest.subject);

    // An IMAP move back to the inbox settles on a new UID, and the next scan
    // sees a message it has never cached under that id.
    app.mail.remapIds();
    await app.backfill.runBackfill();
    await settle();

    const woken = Object.values(app.store().messagesByKey).find(
      (m) => m.headerMessageId === oldest.headerMessageId,
    )!;
    expect(woken.tbId).not.toBe(oldest.tbId);
    // Same message back in the same folder: same row, not a second one.
    expect(woken.key).toBe(oldest.key);
    expect(woken.resurfacedAt).toBe(wakeAt);
    expect(woken.snoozeExpired).toBe(true);
    expect(firstThreadSubject(app)).toBe(oldest.subject);
  });

  it("forgets the wake position once the thread is snoozed again", async () => {
    app = await boot(shapes.standard(many(3, personalMail)));
    await app.store().init();
    await app.backfill.runBackfill();
    await settle();

    const oldest = Object.values(app.store().messagesByKey).sort((a, b) => a.date - b.date)[0]!;
    app.store().snoozeThread([oldest.key], Date.now() - 1_000);
    await settle();
    const { wakeSnoozedMessage } = await import("./snooze");
    await wakeSnoozedMessage(oldest.key, "alarm");
    await settle();
    expect(await app.db.resurfaced.count()).toBe(1);

    const woken = Object.values(app.store().messagesByKey).find(
      (m) => m.headerMessageId === oldest.headerMessageId,
    )!;
    app.store().snoozeThread([woken.key], Date.now() + 60_000);
    await settle();
    expect(await app.db.resurfaced.count()).toBe(0);
  });

  it("puts a manually unsnoozed thread back at its own date", async () => {
    app = await boot(shapes.standard(many(3, personalMail)));
    await app.store().init();
    await app.backfill.runBackfill();
    await settle();

    const oldest = Object.values(app.store().messagesByKey).sort((a, b) => a.date - b.date)[0]!;
    app.store().snoozeThread([oldest.key], Date.now() + 60_000);
    await settle();
    app.store().unsnoozeThread([oldest.key]);
    // Not even briefly on top while the move back is in flight.
    expect(firstThreadSubject(app)).not.toBe(oldest.subject);
    await settle();

    const back = Object.values(app.store().messagesByKey).find(
      (m) => m.headerMessageId === oldest.headerMessageId,
    )!;
    expect(back.snoozed).toBe(false);
    expect(back.resurfacedAt).toBeUndefined();
    expect(await app.db.resurfaced.count()).toBe(0);
    expect(firstThreadSubject(app)).not.toBe(oldest.subject);
  });

  it("snoozes a thread until someday without creating a wake alarm, and unsnoozes cleanly", async () => {
    app = await boot(shapes.standard(many(3, personalMail)));
    await app.store().init();
    await app.backfill.runBackfill();
    await settle();

    const oldest = Object.values(app.store().messagesByKey).sort((a, b) => a.date - b.date)[0]!;
    app.store().snoozeThread([oldest.key], null);
    await settle();

    const record = await app.db.snoozes.get(oldest.key);
    expect(record?.wakeAt).toBeNull();
    expect(app.store().messagesByKey[oldest.key]?.snoozed).toBe(true);
    expect(app.mail.alarmsCreated.size).toBe(0);

    app.store().unsnoozeThread([oldest.key]);
    await settle();

    expect(await app.db.snoozes.get(oldest.key)).toBeUndefined();
    expect(app.store().messagesByKey[oldest.key]?.snoozed).toBe(false);
  });

  it("reconcileSnoozeAlarms wakes overdue snoozes, refreshes future alarms, and isolates failures", async () => {
    app = await boot(shapes.standard(many(4, personalMail)));
    await app.store().init();
    await app.backfill.runBackfill();
    await settle();

    const sorted = Object.values(app.store().messagesByKey).sort((a, b) => a.date - b.date);
    const [failing, overdue, future, someday] = sorted;
    const pastWake = Date.now() - 60_000;
    const futureWake = Date.now() + 3_600_000;

    app.store().snoozeThread([failing!.key], pastWake);
    app.store().snoozeThread([overdue!.key], pastWake);
    app.store().snoozeThread([future!.key], futureWake);
    app.store().snoozeThread([someday!.key], null);
    await settle();

    // Simulate a restart or sleep drift by clearing tracked alarms.
    app.mail.alarmsCreated.clear();

    // Make only the first overdue snooze fail its move (e.g. transient IMAP error).
    const failingRecord = await app.db.snoozes.get(failing!.key);
    const origMove = messenger.messages.move;
    let shouldFail = true;
    messenger.messages.move = (async (ids: number[], folder: unknown) => {
      if (shouldFail && failingRecord?.archivedTbId && ids.includes(failingRecord.archivedTbId)) {
        throw new Error("IMAP offline");
      }
      return origMove(ids, folder as messenger.folders.MailFolderId);
    }) as typeof messenger.messages.move;

    try {
      const { reconcileSnoozeAlarms, snoozeAlarmName } = await import("./snooze");
      await reconcileSnoozeAlarms();
      await settle();

      // The failing snooze stays in db.snoozes so the next sweep retries it.
      expect(await app.db.snoozes.get(failing!.key)).toBeDefined();
      expect(app.store().messagesByKey[failing!.key]?.snoozed).toBe(true);

      // The other overdue snooze still woke despite the earlier failure.
      expect(await app.db.snoozes.get(overdue!.key)).toBeUndefined();
      const wokenOverdue = Object.values(app.store().messagesByKey).find(
        (m) => m.headerMessageId === overdue!.headerMessageId,
      );
      expect(wokenOverdue?.snoozed).toBe(false);
      expect(wokenOverdue?.resurfacedAt).toBe(pastWake);

      // The future snooze had its alarm refreshed; Someday got no alarm.
      expect(app.mail.alarmsCreated.get(snoozeAlarmName(future!.key))).toEqual({ when: futureWake });
      expect(app.mail.alarmsCreated.has(snoozeAlarmName(someday!.key))).toBe(false);

      // Once connectivity returns, the next sweep wakes the previously failed snooze.
      shouldFail = false;
      await reconcileSnoozeAlarms();
      await settle();

      expect(await app.db.snoozes.get(failing!.key)).toBeUndefined();
      const wokenFailing = Object.values(app.store().messagesByKey).find(
        (m) => m.headerMessageId === failing!.headerMessageId,
      );
      expect(wokenFailing?.snoozed).toBe(false);
      expect(wokenFailing?.resurfacedAt).toBe(pastWake);
    } finally {
      messenger.messages.move = origMove;
    }
  });

  it("wakes a snooze cleanly if the message was already moved back to its inbox", async () => {
    app = await boot(shapes.standard(many(3, personalMail)));
    await app.store().init();
    await app.backfill.runBackfill();
    await settle();

    const target = Object.values(app.store().messagesByKey)[0]!;
    const wakeAt = Date.now() - 1_000;
    app.store().snoozeThread([target.key], wakeAt);
    await settle();

    // Move it back to its origin folder outside NeoInbox (e.g. another client).
    const record = (await app.db.snoozes.get(target.key))!;
    await messenger.messages.move(
      [record.archivedTbId!],
      record.originFolderId as unknown as messenger.folders.MailFolderId,
    );
    // Drop the stale archivedTbId so findSnoozedMessage won't find it in archive.
    await app.db.snoozes.put({ ...record, archivedTbId: 999_999 });

    const { wakeSnoozedMessage } = await import("./snooze");
    await wakeSnoozedMessage(target.key, "alarm");
    await settle();

    expect(await app.db.snoozes.get(target.key)).toBeUndefined();
    const woken = Object.values(app.store().messagesByKey).find(
      (m) => m.headerMessageId === target.headerMessageId,
    );
    expect(woken?.snoozed).toBe(false);
    expect(woken?.resurfacedAt).toBe(wakeAt);
  });

  it("wakes due reminders immediately when the tab becomes visible", async () => {
    app = await boot(shapes.standard(many(1, personalMail)));
    await app.store().init();
    await settle();

    const wakeAt = Date.now() + 60_000;
    await app.store().createReminder("Call dentist", { snoozeWakeAt: wakeAt });
    const [reminder] = Object.values(app.store().remindersById);
    expect(reminder?.snoozeWakeAt).toBe(wakeAt);

    // Push snoozeWakeAt into the past without waiting for the 30s interval.
    app.store().snoozeReminder(reminder!.id, Date.now() - 1_000);
    expect(app.store().remindersById[reminder!.id]?.snoozeWakeAt).toBeDefined();

    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));

    const woken = app.store().remindersById[reminder!.id];
    expect(woken?.snoozeWakeAt).toBeUndefined();
    expect(woken?.snoozeExpired).toBe(true);
  });
});
