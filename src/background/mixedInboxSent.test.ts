/**
 * When Thunderbird is configured to store sent mail in Inbox, the Inbox folder
 * carries both `inbox` and `sent` in `specialUse`. NeoInbox must scan it once
 * and split messages by sender rather than letting the sent role overwrite
 * incoming mail.
 */
import { afterEach, describe, expect, it } from "vitest";
import { boot, type Booted } from "../test/boot";
import { settle, type FakeMessageSpec, type FakeMessengerOptions } from "../test/fakeMessenger";

const ME = "me@example.com";
const INBOX = "acc1:inbox";
const ARCHIVE = "acc1:archive";

const mixedAccount = (
  inboxMessages: FakeMessageSpec[] = [],
  archiveMessages: FakeMessageSpec[] = [],
): FakeMessengerOptions => ({
  accounts: [
    {
      id: "acc1",
      identities: [{ email: ME, name: "Me" }],
      folders: [
        {
          id: INBOX,
          name: "Inbox",
          specialUse: ["inbox", "sent"],
          type: "inbox",
          messages: inboxMessages,
        },
        {
          id: ARCHIVE,
          name: "Archive",
          specialUse: ["archives"],
          type: "archives",
          messages: archiveMessages,
        },
      ],
    },
  ],
});

let app: Booted | undefined;
afterEach(async () => {
  await app?.db.delete();
  app = undefined;
});

describe("sent mail stored in Inbox (dual-role folder)", () => {
  it("scans the folder once and splits inbox vs sent by sender", async () => {
    app = await boot(
      mixedAccount([
        {
          author: "Alice <alice@other.com>",
          recipients: [ME],
          subject: "Hello from Alice",
        },
        {
          author: `Me <${ME}>`,
          recipients: ["alice@other.com"],
          subject: "Outbound from me",
        },
        {
          author: `Me <${ME}>`,
          recipients: [ME],
          subject: "Note to self",
        },
      ]),
    );
    await app.store().init();
    await settle();

    await app.backfill.runBackfill();
    await settle();

    // Folder is enumerated once, not a second time as Sent.
    expect(app.mail.calls.enumeratedFolders.filter((id) => id === INBOX)).toHaveLength(1);

    const rows = await app.db.messages.toArray();
    const bySubject = new Map(rows.map((r) => [r.subject, r]));
    expect(bySubject.get("Hello from Alice")?.origin).toBe("inbox");
    expect(bySubject.get("Outbound from me")?.origin).toBe("sent");
    expect(bySubject.get("Note to self")?.origin).toBe("inbox");

    // Outgoing mail should not have its body fetched for classification.
    const outboundTbId = bySubject.get("Outbound from me")!.tbId;
    expect(app.mail.calls.getFull).not.toContain(outboundTbId);
  });

  it("assigns the right origin on live new-mail and move events", async () => {
    app = await boot(
      mixedAccount(
        [],
        [
          {
            author: "Bob <bob@other.com>",
            recipients: [ME],
            subject: "Moved incoming",
          },
          {
            author: `Me <${ME}>`,
            recipients: ["bob@other.com"],
            subject: "Moved outgoing",
          },
        ],
      ),
    );
    await app.store().init();
    await settle();
    await app.backfill.runBackfill();
    await settle();

    app.mail.deliver(INBOX, {
      author: "Carol <carol@other.com>",
      recipients: [ME],
      subject: "Live incoming",
    });
    app.mail.deliver(INBOX, {
      author: `Me <${ME}>`,
      recipients: ["carol@other.com"],
      subject: "Live outgoing",
    });
    await settle();

    // Move both archived messages into the dual-role Inbox.
    const archivedIds = app.mail.idsIn(ARCHIVE);
    await messenger.messages.move(archivedIds, INBOX as unknown as messenger.folders.MailFolderId);
    await settle();

    const rows = await app.db.messages.toArray();
    const bySubject = new Map(rows.map((r) => [r.subject, r]));
    expect(bySubject.get("Live incoming")?.origin).toBe("inbox");
    expect(bySubject.get("Live outgoing")?.origin).toBe("sent");
    expect(bySubject.get("Moved incoming")?.origin).toBe("inbox");
    expect(bySubject.get("Moved outgoing")?.origin).toBe("sent");
  });
});
