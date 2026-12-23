/**
 * Inline compose through the full loop: SPA store → port → background →
 * (fake) Thunderbird compose window → result toast back in the SPA.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComposeDraft } from "../shared/compose";
import { setUndoSendSeconds, DEFAULT_UNDO_SEND_SECONDS } from "../spa/lib/undoSendPrefs";
import { settle, waitFor } from "./fakeMessenger";
import { boot, type Booted } from "./boot";
import { DRAFTS, INBOX, personalMail, shapes } from "./fixtures";

const open = async (): Promise<Booted> => {
  const app = await boot(shapes.standard());
  await app.store().init();
  await settle();
  return app;
};

const toastMessages = (app: Booted): string[] => app.store().toasts.map((t) => t.message);

describe("inline compose", () => {
  it("sends a reply with the typed text above Thunderbird's quote", async () => {
    const app = await open();
    const id = await app.mail.deliver(INBOX, personalMail());
    await settle();

    app.store().composeMessage(
      {
        kind: "replyAll",
        messageKey: app.mail.keyOf(id),
        to: ["Alex <alex@example.com>"],
        cc: [],
        text: "Sounds good\nsee you",
      },
      true,
    );
    expect(toastMessages(app)).toContain("Sending…");
    await waitFor(() => app.mail.calls.sent.length === 1);
    await settle();

    expect(app.mail.calls.compose.at(-1)).toMatchObject({
      kind: "reply",
      args: [id, "replyToAll", { to: ["Alex <alex@example.com>"], cc: [] }],
    });
    expect(app.mail.calls.sent[0]!.body).toBe(
      "<html><body><div>Sounds good<br>see you</div><br><blockquote>quoted</blockquote></body></html>",
    );
    // Focus went back to the window the user was in before the send ran.
    expect(app.mail.calls.focusedWindows).toEqual([1]);
    expect(toastMessages(app)).toContain("Message sent");
    expect(toastMessages(app)).not.toContain("Sending…");
  });

  it("sends an edited draft in place of what it said before, keeping the quote", async () => {
    const app = await open();
    const draftId = app.mail.insert(DRAFTS, personalMail());
    await app.backfill.runBackfill();
    app.store().composeMessage(
      {
        kind: "draft",
        messageKey: app.mail.keyOf(draftId),
        identityId: "id2",
        to: ["Ann <ann@example.com>"],
        cc: [],
        text: "New text",
        html: "<b>New</b> text",
      },
      true,
    );
    await waitFor(() => app.mail.calls.sent.length === 1);

    expect(app.mail.calls.compose.at(-1)).toMatchObject({
      kind: "new",
      args: [draftId, { to: ["Ann <ann@example.com>"], cc: [], identityId: "id2" }],
    });
    expect(app.mail.calls.sent[0]!.body).toBe(
      '<html><body><div><b>New</b> text</div><br><div class="moz-cite-prefix">On Mon, Ann wrote:</div><blockquote type="cite">quoted</blockquote></body></html>',
    );
  });

  it("leaves the window open, without sending, when finishing in Thunderbird", async () => {
    const app = await open();
    app.store().composeMessage(
      {
        kind: "new",
        to: ["bob@example.com"],
        cc: [],
        bcc: ["secret@example.com"],
        subject: "Hi",
        text: "Draft",
      },
      false,
    );
    await waitFor(() => app.mail.calls.compose.length === 1);
    await settle();

    expect(app.mail.calls.compose[0]).toMatchObject({
      kind: "new",
      args: [{ to: ["bob@example.com"], cc: [], bcc: ["secret@example.com"], subject: "Hi" }],
    });
    expect(app.mail.calls.sent).toEqual([]);
    expect(app.mail.calls.focusedWindows).toEqual([]);
    expect(toastMessages(app)).not.toContain("Sending…");
  });

  it("reports a failed send and brings the compose window forward", async () => {
    const app = await open();
    app.mail.failNextSend = "SMTP refused";
    app.store().composeMessage(
      { kind: "new", to: ["bob@example.com"], cc: [], subject: "Hi", text: "x" },
      true,
    );
    await waitFor(() => toastMessages(app).some((m) => m.startsWith("Couldn't send")));

    expect(toastMessages(app)).toContain(
      "Couldn't send — SMTP refused. It's still open in Thunderbird.",
    );
    // Back to the previous window for the send, then up to the compose window.
    expect(app.mail.calls.focusedWindows).toEqual([1, 100]);
  });

  it("attaches the user's files to the compose window before sending", async () => {
    const app = await open();
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    app.store().composeMessage(
      { kind: "new", to: ["bob@example.com"], cc: [], subject: "Notes", text: "attached", attachments: [file] },
      true,
    );
    await waitFor(() => app.mail.calls.sent.length === 1);

    expect(app.mail.calls.sent[0]!.attachments).toEqual([{ file }]);
  });

  describe("pending replies", () => {
    const reply = (messageKey: string): ComposeDraft => ({
      kind: "reply",
      messageKey,
      to: ["Alex <alex@example.com>"],
      cc: [],
      text: "On my way",
    });
    const pending = {
      threadId: "t1",
      knownKeys: [],
      author: "Me <me@example.com>",
      to: ["Alex <alex@example.com>"],
      cc: [],
      text: "On my way",
    };

    it("shows the reply while it sends, and keeps it once sent until its Sent copy lands", async () => {
      const app = await open();
      const id = await app.mail.deliver(INBOX, personalMail());
      await settle();

      app.store().composeMessage(reply(app.mail.keyOf(id)), true, pending);
      expect(app.store().pendingReplies).toMatchObject([{ text: "On my way", status: "sending" }]);
      await waitFor(() => toastMessages(app).includes("Message sent"));
      await settle();

      const [sent] = app.store().pendingReplies;
      expect(sent?.status).toBe("sent");
      // Thunderbird filed the Sent copy, which is what replaces the preview.
      expect(
        Object.values(app.store().messagesByKey).some(
          (m) => m.origin === "sent" && m.recipients.includes("Alex <alex@example.com>"),
        ),
      ).toBe(true);
      app.store().settlePendingReply(sent!.requestId);
      expect(app.store().pendingReplies).toEqual([]);
    });

    it("drops the preview when the send fails, since it's still open in Thunderbird", async () => {
      const app = await open();
      const id = await app.mail.deliver(INBOX, personalMail());
      await settle();
      app.mail.failNextSend = "SMTP refused";

      app.store().composeMessage(reply(app.mail.keyOf(id)), true, pending);
      await waitFor(() => toastMessages(app).some((m) => m.startsWith("Couldn't send")));
      expect(app.store().pendingReplies).toEqual([]);
    });

    it("shows nothing for a reply opened in Thunderbird to finish", async () => {
      const app = await open();
      const id = await app.mail.deliver(INBOX, personalMail());
      await settle();

      app.store().composeMessage(reply(app.mail.keyOf(id)), false, pending);
      expect(app.store().pendingReplies).toEqual([]);
    });
  });

  describe("undo send", () => {
    afterEach(() => {
      setUndoSendSeconds(DEFAULT_UNDO_SEND_SECONDS);
    });

    it("holds the send and cancels it without calling Thunderbird when Undo is clicked", async () => {
      const app = await open();
      const id = await app.mail.deliver(INBOX, personalMail());
      await settle();
      const onUndo = vi.fn();

      app.store().composeMessage(
        {
          kind: "reply",
          messageKey: app.mail.keyOf(id),
          to: ["Alex <alex@example.com>"],
          cc: [],
          text: "Oops",
        },
        true,
        {
          threadId: "t1",
          knownKeys: [],
          author: "Me <me@example.com>",
          to: ["Alex <alex@example.com>"],
          cc: [],
          text: "Oops",
        },
        onUndo,
      );

      const undoToast = app.store().toasts.find((t) => t.undoSend);
      expect(undoToast).toBeDefined();
      expect(undoToast?.message).toBe("Sent");
      expect(app.mail.calls.compose).toEqual([]);
      expect(app.store().pendingReplies).toMatchObject([{ text: "Oops", status: "sent" }]);

      app.store().undoToast(undoToast!.id);
      await settle();

      expect(onUndo).toHaveBeenCalledTimes(1);
      expect(app.mail.calls.compose).toEqual([]);
      expect(app.mail.calls.sent).toEqual([]);
      expect(app.store().pendingReplies).toEqual([]);
      expect(app.store().toasts).toEqual([]);
    });

    it("commits the queued send immediately when the toast is dismissed", async () => {
      const app = await open();
      const onUndo = vi.fn();

      app.store().composeMessage(
        { kind: "new", to: ["bob@example.com"], cc: [], subject: "Hi", text: "Send now" },
        true,
        undefined,
        onUndo,
      );

      const undoToast = app.store().toasts.find((t) => t.undoSend);
      expect(undoToast).toBeDefined();
      expect(app.mail.calls.sent).toEqual([]);

      app.store().dismissToast(undoToast!.id);
      expect(app.store().toasts).toEqual([]);
      await waitFor(() => app.mail.calls.sent.length === 1);
      await settle();

      expect(onUndo).not.toHaveBeenCalled();
      expect(app.store().toasts).toEqual([]);
    });

    it("still reports an error toast if a committed undo-send fails", async () => {
      const app = await open();
      app.mail.failNextSend = "SMTP refused";
      const onUndo = vi.fn();

      app.store().composeMessage(
        { kind: "new", to: ["bob@example.com"], cc: [], subject: "Hi", text: "Fail" },
        true,
        undefined,
        onUndo,
      );

      const undoToast = app.store().toasts.find((t) => t.undoSend);
      app.store().dismissToast(undoToast!.id);
      await waitFor(() => toastMessages(app).some((m) => m.startsWith("Couldn't send")));

      expect(toastMessages(app)).toContain(
        "Couldn't send — SMTP refused. It's still open in Thunderbird.",
      );
    });

    it("sends immediately when Undo Send is turned off", async () => {
      setUndoSendSeconds(0);
      const app = await open();
      const onUndo = vi.fn();

      app.store().composeMessage(
        { kind: "new", to: ["bob@example.com"], cc: [], subject: "Hi", text: "Immediate" },
        true,
        undefined,
        onUndo,
      );

      expect(app.store().toasts.some((t) => t.undoSend)).toBe(false);
      await waitFor(() => app.mail.calls.sent.length === 1);
      expect(onUndo).not.toHaveBeenCalled();
    });
  });
});
