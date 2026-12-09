/**
 * An in-memory stand-in for the Thunderbird `messenger.*` API, good enough to
 * run the real background modules against.
 *
 * It is stateful: archive/move/delete relocate messages between folders, and
 * the message events fire the way Thunderbird fires them. What makes it worth
 * having over a plain mock is the failure injection — the bugs this codebase
 * has actually hit came from bodies that weren't downloaded yet, folder
 * listings that stalled, and ids Thunderbird renumbered between sessions, so
 * all three are first-class here.
 */
import { keyOfHeader } from "../background/messageMap";

type Listener<A extends unknown[]> = (...args: A) => unknown;

class Event<A extends unknown[]> {
  readonly listeners: Listener<A>[] = [];
  addListener = (cb: Listener<A>): void => {
    this.listeners.push(cb);
  };
  removeListener = (cb: Listener<A>): void => {
    const i = this.listeners.indexOf(cb);
    if (i >= 0) this.listeners.splice(i, 1);
  };
  hasListener = (cb: Listener<A>): boolean => this.listeners.includes(cb);
  /** Fires listeners and awaits them, so tests can assert on settled state. */
  emit = async (...args: A): Promise<void> => {
    for (const cb of [...this.listeners]) await cb(...args);
  };
  /** Fires listeners without awaiting, for the APIs Thunderbird calls synchronously. */
  emitSync = (...args: A): void => {
    for (const cb of [...this.listeners]) track(cb(...args));
  };
}

/**
 * Work kicked off by a synchronous dispatch. Handlers on both sides of the
 * port are async, so tests need a way to wait for the consequences of a
 * message rather than just its delivery.
 */
const inFlight: Promise<unknown>[] = [];

const track = (value: unknown): void => {
  if (value && typeof (value as Promise<unknown>).then === "function") {
    inFlight.push(value as Promise<unknown>);
  }
};

/**
 * Drains everything the last dispatch set in motion, including follow-on work.
 *
 * Runs a fixed number of macrotask turns rather than stopping at the first
 * quiet one: handlers on both sides hand off through Dexie, whose callbacks
 * land a turn later, so an early exit would sample the state mid-flight.
 */
export const settle = async (rounds = 12): Promise<void> => {
  for (let i = 0; i < rounds; i++) {
    const batch = inFlight.splice(0, inFlight.length);
    if (batch.length) await Promise.allSettled(batch);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

/**
 * Waits for a condition instead of a fixed number of turns. Needed for the
 * paths that deliberately take wall-clock time — archive failures retry on a
 * ladder of sleeps before giving up, so the outcome arrives seconds later.
 */
export const waitFor = async (
  predicate: () => boolean,
  label = "condition",
  timeoutMs = 10_000,
): Promise<void> => {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error(`waitFor(${label}) timed out after ${timeoutMs}ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

/**
 * One end of a port. Two are linked back to back so the real SPA store and the
 * real background port server can talk to each other in one process.
 */
export class FakePort {
  readonly sent: unknown[] = [];
  readonly onMessage = new Event<[unknown]>();
  readonly onDisconnect = new Event<[]>();
  peer: FakePort | null = null;

  constructor(readonly name: string) {}

  postMessage = (msg: unknown): void => {
    this.sent.push(msg);
    if (!this.peer) return;
    this.peer.onMessage.emitSync(msg);
  };

  /** Drops the connection, as a background restart would. */
  disconnect = (): void => {
    const peer = this.peer;
    this.peer = null;
    if (peer) {
      peer.peer = null;
      peer.onDisconnect.emitSync();
    }
    this.onDisconnect.emitSync();
  };
}

const linkPorts = (name: string): { client: FakePort; server: FakePort } => {
  const client = new FakePort(name);
  const server = new FakePort(name);
  client.peer = server;
  server.peer = client;
  return { client, server };
};

/**
 * A file the fake serves: the bytes, or a URL to fetch them from when first
 * asked (the demo's photos, which would bloat the bundle as inline blobs).
 */
export type FakeFile = Blob | string;

const served = async (file: FakeFile | undefined): Promise<Blob | undefined> =>
  typeof file === "string" ? (await fetch(file)).blob() : file;

export interface FakeMessageSpec {
  id?: number;
  headerMessageId?: string;
  author?: string;
  subject?: string;
  date?: Date | number;
  read?: boolean;
  tags?: string[];
  size?: number;
  recipients?: string[];
  ccList?: string[];
  bccList?: string[];
  /** Full headers getFull() returns — where every List-* classifier rule looks. */
  headers?: Record<string, string[]>;
  /** HTML body, only needed by attachment/cid tests. */
  html?: string;
  /** Plain-text body, served as a text/plain part alongside any HTML. */
  text?: string;
  /**
   * What listAttachments() reports. getAttachmentFile() serves `file`, or an
   * empty blob without one.
   */
  attachments?: { name: string; contentType: string; size: number; file?: FakeFile }[];
  /**
   * When true getFull() rejects, reproducing an IMAP message whose body has
   * not been synced yet. This is the state a backlog arrives in, and the
   * reason classification can decide a category from headers alone.
   */
  bodyUnavailable?: boolean;
}

export interface FakeFolderSpec {
  id: string;
  name?: string;
  /** Modern role marker; `type` is the deprecated fallback some setups still use. */
  specialUse?: string[];
  type?: string;
  messages?: FakeMessageSpec[];
  /** Nested folders, e.g. the dated `Archives/2026` Thunderbird archives into. */
  subFolders?: FakeFolderSpec[];
}

const flattenFolders = (folders: readonly FakeFolderSpec[]): FakeFolderSpec[] =>
  folders.flatMap((f) => [f, ...flattenFolders(f.subFolders ?? [])]);

export interface FakeAccountSpec {
  id: string;
  name?: string;
  identities?: { email: string; name?: string }[];
  folders: FakeFolderSpec[];
  /**
   * Gmail's labels-as-folders: the archive is All Mail, which holds every
   * message whatever else it is filed under. Moving out of it only adds a
   * label, so the All Mail copy stays put; moving into it only removes one.
   */
  gmail?: boolean;
}

export interface FakeMessengerOptions {
  accounts: FakeAccountSpec[];
  /** Page size for list()/query(); small values exercise continueList paging. */
  pageSize?: number;
  /** Address-book cards, all in one local book. */
  contacts?: { emails: string[]; name?: string; photo?: FakeFile }[];
}

interface StoredMessage {
  id: number;
  folderId: string;
  headerMessageId: string;
  author: string;
  subject: string;
  date: Date;
  read: boolean;
  junk: boolean;
  tags: string[];
  size: number;
  recipients: string[];
  ccList: string[];
  bccList: string[];
  headers: Record<string, string[]>;
  html?: string;
  text?: string;
  attachments: { name: string; contentType: string; size: number; file?: FakeFile }[];
  bodyUnavailable: boolean;
}

export type HangableCall = "list" | "continueList" | "query" | "getFull" | "getFolderInfo";

const never = (): Promise<never> => new Promise<never>(() => {});

export class FakeMessenger {
  private messages = new Map<number, StoredMessage>();
  private folderOwner = new Map<string, string>();
  private folderSpecs = new Map<string, FakeFolderSpec>();
  private pages = new Map<string, messenger.messages.MessageHeader[]>();
  private nextId = 1;
  private nextPage = 1;
  private hanging = new Set<HangableCall>();
  private failing = new Map<HangableCall, string>();
  private gmailAccounts = new Set<string>();
  /**
   * When true move() resolves without the copies it made, as an IMAP move does
   * when the destination folder hasn't synced them yet. onMoved still fires.
   */
  withholdMoveResults = false;

  readonly storageData: Record<string, unknown> = {};
  readonly alarmsCreated = new Map<string, unknown>();
  /**
   * Call counts, for asserting on cost rather than just correctness. `query`
   * matters most: a Message-ID lookup walks the account and is the expensive
   * path a sweep has to ration. `getFull` and `listAttachments` are per-message
   * round trips on IMAP, so ingesting a message should reach for each at most
   * once.
   */
  readonly calls = {
    getFull: [] as number[],
    listAttachments: [] as number[],
    query: 0,
    list: 0,
    /**
     * Folders walked end to end, by id — every list(), plus any query() broad
     * enough to need one (no headerMessageId to narrow it). Enumerating a
     * folder is what makes Thunderbird sync that folder's headers, so this is
     * the list a test asserts against: the archive appearing here means
     * NeoInbox just pulled headers for all of All Mail.
     *
     * `undefined` marks an unscoped query, which walks every folder there is.
     */
    enumeratedFolders: [] as (string | undefined)[],
    /**
     * Folder ids resolved by a single Message-ID lookup. Cheap and indexed —
     * finding one archived message this way is fine, which is what lets Done
     * and Snooze work without ever reading the archive.
     */
    pointLookups: [] as (string | undefined)[],
    /** Compose windows the SPA asked Thunderbird to open, in order. */
    compose: [] as { kind: "new" | "reply" | "forward"; args: unknown[] }[],
    /** Final compose details of every window sendMessage() was called on. */
    sent: [] as messenger.compose.ComposeDetails[],
    /** Windows focused through windows.update, in order. */
    focusedWindows: [] as number[],
    /** URLs handed to the system browser through windows.openDefaultBrowser. */
    openedUrls: [] as string[],
    /** Windows opened through windows.create, e.g. NeoInbox's own in window mode. */
    createdWindows: [] as messenger.windows._CreateCreateData[],
    quickFilters: [] as { tabId: number; properties: messenger.mailTabs._SetQuickFilterProperties }[],
    /** Folders shown in a new mail tab through mailTabs.create, by id. */
    mailTabFolders: [] as (string | undefined)[],
  };

  /** Open compose windows by tab id; tab and window ids are the same here. */
  private composeTabs = new Map<number, messenger.compose.ComposeDetails>();
  /** The message each compose window replies to or forwards, for its Sent copy. */
  private composeSources = new Map<number, number>();
  private nextComposeTab = 100;
  private onAfterSend = new Event<[unknown, unknown]>();
  /**
   * How long after sendMessage() resolves the Sent copy is filed and
   * onAfterSend fires; in Thunderbird it trails the send by a beat.
   */
  sentCopyDelayMs = 0;
  /** Makes the next compose.sendMessage() reject, as a refused SMTP send would. */
  failNextSend: string | null = null;

  private openCompose(kind: "new" | "reply" | "forward", args: unknown[]) {
    this.calls.compose.push({ kind, args });
    const details = (args.find((a) => a && typeof a === "object") ?? {}) as
      messenger.compose.ComposeDetails;
    const id = this.nextComposeTab++;
    if (kind !== "new" && typeof args[0] === "number") this.composeSources.set(id, args[0]);
    const quote = kind === "new" ? "" : "<blockquote>quoted</blockquote>";
    // beginNew(messageId) reopens a saved draft: what was written, then the quote.
    const body =
      kind === "new" && typeof args[0] === "number"
        ? '<div>Old draft text</div><br><div class="moz-cite-prefix">On Mon, Ann wrote:</div><blockquote type="cite">quoted</blockquote>'
        : quote;
    this.composeTabs.set(id, {
      ...details,
      isPlainText: false,
      body: `<html><body>${body}</body></html>`,
    });
    return { id, windowId: id };
  }

  constructor(private options: FakeMessengerOptions) {
    for (const account of options.accounts) {
      if (account.gmail) this.gmailAccounts.add(account.id);
      for (const folder of flattenFolders(account.folders)) {
        this.folderOwner.set(folder.id, account.id);
        this.folderSpecs.set(folder.id, folder);
        for (const spec of folder.messages ?? []) this.insert(folder.id, spec);
      }
    }
  }

  // ---------------------------------------------------------------- fixtures

  /** Adds a message and returns its id, without firing events. */
  insert(folderId: string, spec: FakeMessageSpec = {}): number {
    const id = spec.id ?? this.nextId++;
    if (id >= this.nextId) this.nextId = id + 1;
    this.messages.set(id, {
      id,
      folderId,
      headerMessageId: spec.headerMessageId ?? `<msg-${id}@example.com>`,
      author: spec.author ?? "Someone <someone@example.com>",
      subject: spec.subject ?? `Message ${id}`,
      date: spec.date instanceof Date ? spec.date : new Date(spec.date ?? Date.now()),
      read: spec.read ?? false,
      junk: false,
      tags: spec.tags ?? [],
      size: spec.size ?? 1024,
      recipients: spec.recipients ?? ["me@example.com"],
      ccList: spec.ccList ?? [],
      bccList: spec.bccList ?? [],
      headers: spec.headers ?? {},
      html: spec.html,
      attachments: spec.attachments ?? [],
      text: spec.text,
      bodyUnavailable: spec.bodyUnavailable ?? false,
    });
    return id;
  }

  /**
   * Removes a message without firing anything — mail that left the mailbox
   * while NeoInbox wasn't listening, which is the state drift detection is
   * there to notice. The counterpart to insert().
   */
  remove(id: number): void {
    this.messages.delete(id);
  }

  /**
   * Files a sent message in its account's Sent folder, threaded under what it
   * replied to, and fires onAfterSend with it — Thunderbird's half of a send.
   */
  private fileSentCopy(
    tabId: number,
    details: messenger.compose.ComposeDetails,
    sourceId: number | undefined,
  ): void {
    const source = sourceId === undefined ? undefined : this.messages.get(sourceId);
    const accountId = source ? this.folderOwner.get(source.folderId) : this.options.accounts[0]?.id;
    const account = this.options.accounts.find((a) => a.id === accountId);
    const sentFolder = account?.folders.find((f) => f.specialUse?.includes("sent"));
    if (!account || !sentFolder) {
      this.onAfterSend.emitSync({ id: tabId }, { mode: "sendNow", messages: [] });
      return;
    }
    const identities = account.identities ?? [{ email: `${account.id}@example.com` }];
    const identity =
      identities[Number(details.identityId?.split("-id")[1] ?? 0)] ?? identities[0]!;
    const asList = (v: unknown): string[] => (Array.isArray(v) ? v : v ? [String(v)] : []);
    const headers: Record<string, string[]> = {};
    if (source) {
      headers["In-Reply-To"] = [source.headerMessageId];
      headers["References"] = [source.headerMessageId];
    }
    const id = this.insert(sentFolder.id, {
      author: identity.name ? `${identity.name} <${identity.email}>` : identity.email,
      recipients: asList(details.to),
      ccList: asList(details.cc),
      subject: details.subject || (source ? `Re: ${source.subject.replace(/^Re: /, "")}` : ""),
      read: true,
      headers,
      html: details.body,
      text: details.plainTextBody,
    });
    this.onAfterSend.emitSync(
      { id: tabId },
      { mode: "sendNow", messages: [this.header(this.require(id))] },
    );
  }

  /** Adds a message and fires onNewMailReceived, as a delivery would. */
  async deliver(folderId: string, spec: FakeMessageSpec = {}): Promise<number> {
    return (await this.deliverMany(folderId, [spec]))[0]!;
  }

  /**
   * Adds several messages under one onNewMailReceived, the way a new
   * account's first download or a long-offline backlog arrives.
   */
  async deliverMany(folderId: string, specs: FakeMessageSpec[]): Promise<number[]> {
    const ids = specs.map((spec) => this.insert(folderId, spec));
    await this.messagesApi.onNewMailReceived.emit(
      this.folderRef(folderId),
      this.paginateHeaders(ids.map((id) => this.header(this.require(id)))),
    );
    return ids;
  }

  /**
   * Adds a message Thunderbird never announces: no onNewMailReceived, only
   * the folder's message count changing, as a forward from your own alt
   * account arrived on Gmail.
   */
  async deliverUnannounced(folderId: string, spec: FakeMessageSpec = {}): Promise<number> {
    const id = this.insert(folderId, spec);
    await this.foldersApi.onFolderInfoChanged.emit(this.folderRef(folderId), {
      totalMessageCount: this.idsIn(folderId).length,
    });
    return id;
  }

  /**
   * Moves messages and fires onMoved — what archiving from Thunderbird's own
   * UI, or from another client, looks like to the extension.
   */
  async moveTo(ids: number[], targetId: string): Promise<void> {
    await this.moveInternal(ids, targetId);
  }

  /**
   * Renumbers every message, preserving Message-IDs — what Thunderbird does
   * when it rebuilds a folder database, and what strands cached numeric ids.
   */
  remapIds(offset = 10_000): void {
    const remapped = new Map<number, StoredMessage>();
    for (const msg of this.messages.values()) {
      const id = msg.id + offset;
      remapped.set(id, { ...msg, id });
    }
    this.messages = remapped;
    this.nextId += offset;
  }

  /** Makes the named call never settle, as a stalled IMAP connection would. */
  hang(call: HangableCall): void {
    this.hanging.add(call);
  }

  unhang(call: HangableCall): void {
    this.hanging.delete(call);
  }

  /**
   * Makes the named call reject immediately. The fast-failing equivalent of
   * hang() for asserting that a broken scan still releases the queue flag,
   * without waiting out the real timeout.
   */
  fail(call: HangableCall, message = `${call} failed`): void {
    this.failing.set(call, message);
  }

  unfail(call: HangableCall): void {
    this.failing.delete(call);
  }

  private guard(call: HangableCall): Promise<never> | null {
    const failure = this.failing.get(call);
    if (failure) return Promise.reject(new Error(failure));
    if (this.hanging.has(call)) return never();
    return null;
  }

  /** The cache key NeoInbox gives this message where it lies now. */
  keyOf(id: number): string {
    return keyOfHeader(this.header(this.require(id)));
  }

  /**
   * Hands out every id afresh from 1, in a different order: a Thunderbird
   * restart. Unlike remapIds, the new ids collide with the old ones, so a
   * row cached under one now names a different message.
   */
  restartIds(): void {
    const all = [...this.messages.values()].reverse();
    this.messages = new Map(all.map((msg, i) => [i + 1, { ...msg, id: i + 1 }]));
    this.nextId = all.length + 1;
  }

  idsIn(folderId: string): number[] {
    return [...this.messages.values()]
      .filter((m) => m.folderId === folderId)
      .map((m) => m.id)
      .sort((a, b) => a - b);
  }

  folderOf(id: number): string | undefined {
    return this.messages.get(id)?.folderId;
  }

  isJunk(id: number): boolean | undefined {
    return this.messages.get(id)?.junk;
  }

  // ------------------------------------------------------------------ shared

  private folderRef(folderId: string): { id: string; accountId: string; name: string } {
    return {
      id: folderId,
      accountId: this.folderOwner.get(folderId) ?? "",
      name: this.folderSpecs.get(folderId)?.name ?? folderId,
    };
  }

  private header(msg: StoredMessage): messenger.messages.MessageHeader {
    return {
      id: msg.id,
      headerMessageId: msg.headerMessageId,
      subject: msg.subject,
      author: msg.author,
      recipients: msg.recipients,
      ccList: msg.ccList,
      bccList: msg.bccList,
      date: msg.date,
      read: msg.read,
      junk: msg.junk,
      size: msg.size,
      tags: msg.tags,
      folder: this.folderRef(msg.folderId),
    } as unknown as messenger.messages.MessageHeader;
  }

  private require(id: number): StoredMessage {
    const msg = this.messages.get(id);
    if (!msg) throw new Error(`Message not found: ${id}.`);
    return msg;
  }

  private paginate(rows: StoredMessage[]): { id: string | null; messages: messenger.messages.MessageHeader[] } {
    return this.paginateHeaders(rows.map((m) => this.header(m)));
  }

  /** Event payloads page like list() does: past a page, the rest is behind continueList. */
  private paginateHeaders(
    headers: messenger.messages.MessageHeader[],
  ): { id: string | null; messages: messenger.messages.MessageHeader[] } {
    const size = this.options.pageSize ?? Number.MAX_SAFE_INTEGER;
    const head = headers.slice(0, size);
    const tail = headers.slice(size);
    let pageId: string | null = null;
    if (tail.length) {
      pageId = `page-${this.nextPage++}`;
      this.pages.set(pageId, tail);
    }
    return { id: pageId, messages: head };
  }

  private folderIdOf(ref: unknown): string {
    if (typeof ref === "string") return ref;
    return (ref as { id?: string })?.id ?? "";
  }

  private archiveFolderFor(accountId: string): string | undefined {
    for (const folder of this.folderSpecs.values()) {
      if (
        this.folderOwner.get(folder.id) === accountId &&
        (folder.specialUse?.includes("archives") || folder.type === "archives")
      ) {
        return folder.id;
      }
    }
    return undefined;
  }

  /**
   * Like Thunderbird, a move hands the message a new id ("it does not follow
   * an email that has been moved to a different folder"), and the event
   * carries full headers: the originals as they were, the copies as they are.
   */
  private async moveInternal(ids: number[], targetId: string): Promise<messenger.messages.MessageHeader[]> {
    const originals = ids.map((id) => this.header(this.require(id)));
    const moved: StoredMessage[] = [];
    for (const id of ids) {
      const msg = this.require(id);
      const accountId = this.folderOwner.get(msg.folderId) ?? "";
      const allMail = this.gmailAccounts.has(accountId) ? this.archiveFolderFor(accountId) : undefined;
      if (allMail && targetId === allMail) {
        // Removing a label: the All Mail copy is already there.
        const existing = [...this.messages.values()].find(
          (m) => m.folderId === allMail && m.headerMessageId === msg.headerMessageId,
        );
        if (existing) {
          this.messages.delete(id);
          moved.push(existing);
          continue;
        }
      }
      // Adding a label leaves the All Mail copy where it was.
      if (!allMail || msg.folderId !== allMail) this.messages.delete(id);
      const copy = { ...msg, id: this.nextId++, folderId: targetId };
      this.messages.set(copy.id, copy);
      moved.push(copy);
    }
    await this.messagesApi.onMoved.emit(
      this.paginateHeaders(originals),
      this.paginateHeaders(moved.map((m) => this.header(m))),
    );
    return moved.map((m) => this.header(m));
  }

  // --------------------------------------------------------------------- api

  readonly messagesApi = {
    onNewMailReceived: new Event<[{ id: string; accountId: string; name: string }, { id: string | null; messages: messenger.messages.MessageHeader[] }]>(),
    onUpdated: new Event<[messenger.messages.MessageHeader, { tags?: string[]; read?: boolean; junk?: boolean }]>(),
    onDeleted: new Event<[{ id: string | null; messages: messenger.messages.MessageHeader[] }]>(),
    onMoved: new Event<[{ id: string | null; messages: messenger.messages.MessageHeader[] }, { id: string | null; messages: messenger.messages.MessageHeader[] }]>(),

    get: async (id: number) => this.header(this.require(id)),

    getFull: async (id: number) => {
      const blocked = this.guard("getFull");
      if (blocked) return blocked;
      this.calls.getFull.push(id);
      const msg = this.require(id);
      // The whole point of the flag: a body Thunderbird hasn't fetched yet
      // makes getFull reject, and classification falls back to bare headers.
      if (msg.bodyUnavailable) throw new Error(`Message not available offline: ${id}`);
      return {
        contentType: "message/rfc822",
        headers: msg.headers,
        parts: [
          ...(msg.text !== undefined
            ? [{ contentType: "text/plain", body: msg.text, parts: [] }]
            : []),
          ...(msg.html !== undefined
            ? [{ contentType: "text/html", body: msg.html, parts: [] }]
            : []),
        ],
      } as unknown as messenger.messages.MessagePart;
    },

    list: async (ref: unknown) => {
      const blocked = this.guard("list");
      if (blocked) return blocked;
      this.calls.list++;
      const folderId = this.folderIdOf(ref);
      this.calls.enumeratedFolders.push(folderId);
      return this.paginate([...this.messages.values()].filter((m) => m.folderId === folderId));
    },

    continueList: async (pageId: string) => {
      const blocked = this.guard("continueList");
      if (blocked) return blocked;
      const rest = this.pages.get(pageId) ?? [];
      this.pages.delete(pageId);
      return this.paginateHeaders(rest);
    },

    query: async (q: {
      folderId?: unknown;
      fromDate?: Date;
      headerMessageId?: string;
      accountId?: string;
    }) => {
      const blocked = this.guard("query");
      if (blocked) return blocked;
      this.calls.query++;
      const scope = q.folderId === undefined ? undefined : this.folderIdOf(q.folderId);
      // A Message-ID narrows the query to one message however wide its folder
      // scope is; anything else has to walk whatever it was pointed at.
      if (q.headerMessageId !== undefined) this.calls.pointLookups.push(scope);
      else this.calls.enumeratedFolders.push(scope);
      let rows = [...this.messages.values()];
      if (scope !== undefined) {
        rows = rows.filter((m) => m.folderId === scope);
      }
      if (q.accountId !== undefined) {
        rows = rows.filter((m) => this.folderOwner.get(m.folderId) === q.accountId);
      }
      if (q.headerMessageId !== undefined) {
        rows = rows.filter((m) => m.headerMessageId === q.headerMessageId);
      }
      if (q.fromDate) {
        const from = q.fromDate.getTime();
        rows = rows.filter((m) => m.date.getTime() >= from);
      }
      return this.paginate(rows);
    },

    move: async (ids: number[], target: unknown) => {
      const moved = await this.moveInternal(ids, this.folderIdOf(target));
      return { messages: this.withholdMoveResults ? [] : moved };
    },

    archive: async (ids: number[]) => {
      for (const id of ids) {
        const msg = this.require(id);
        const accountId = this.folderOwner.get(msg.folderId) ?? "";
        const target = this.archiveFolderFor(accountId);
        if (!target) throw new Error("No Archives folder configured for this account");
        // Thunderbird quietly skips mail that is already in the archive.
        if (msg.folderId === target) continue;
        await this.moveInternal([id], target);
      }
    },

    delete: async (ids: number[], _options?: unknown) => {
      const headers = ids.map((id) => this.header(this.require(id)));
      for (const id of ids) this.messages.delete(id);
      await this.messagesApi.onDeleted.emit(this.paginateHeaders(headers));
    },

    update: async (id: number, props: { read?: boolean; junk?: boolean; tags?: string[] }) => {
      const msg = this.require(id);
      if (props.read !== undefined) msg.read = props.read;
      if (props.junk !== undefined) msg.junk = props.junk;
      if (props.tags !== undefined) msg.tags = props.tags;
      await this.messagesApi.onUpdated.emit(this.header(msg), props);
    },

    listAttachments: async (id: number) => {
      const msg = this.require(id);
      this.calls.listAttachments.push(id);
      return msg.attachments.map(({ file: _file, ...a }, i) => ({ ...a, partName: `1.${i + 2}` }));
    },

    getAttachmentFile: async (id: number, partName: string) =>
      served(this.require(id).attachments.find((_, i) => `1.${i + 2}` === partName)?.file) ?? new Blob([]),
  };

  readonly foldersApi = {
    onCreated: new Event<[]>(),
    onRenamed: new Event<[]>(),
    onMoved: new Event<[]>(),
    onDeleted: new Event<[]>(),
    onUpdated: new Event<[]>(),
    onFolderInfoChanged: new Event<[{ id: string; accountId: string; name: string }, { totalMessageCount?: number }]>(),
    getFolderInfo: async (ref: unknown) => {
      const blocked = this.guard("getFolderInfo");
      if (blocked) return blocked;
      const folderId = this.folderIdOf(ref);
      return {
        totalMessageCount: [...this.messages.values()].filter((m) => m.folderId === folderId).length,
        unreadMessageCount: 0,
      };
    },
  };

  readonly alarmsApi = {
    onAlarm: new Event<[{ name: string }]>(),
    create: async (name: string, info: unknown) => {
      this.alarmsCreated.set(name, info);
    },
    clear: async (name: string) => this.alarmsCreated.delete(name),
  };

  /** Client ends handed out by runtime.connect, newest last. */
  readonly ports: FakePort[] = [];

  readonly runtimeApi = {
    onStartup: new Event<[]>(),
    onInstalled: new Event<[{ reason: string }]>(),
    onConnect: new Event<[FakePort]>(),
    getURL: (path: string): string =>
      `${typeof location !== "undefined" ? location.origin : "moz-extension://neoinbox"}/${path.replace(/^\/+/, "")}`,
    connect: ({ name }: { name: string }): FakePort => {
      const { client, server } = linkPorts(name);
      this.ports.push(client);
      // Thunderbird hands the background its end synchronously, before
      // connect() returns to the caller.
      this.runtimeApi.onConnect.emitSync(server);
      return client;
    },
  };

  /** The most recent client-side port, i.e. the one the SPA store is holding. */
  get port(): FakePort | undefined {
    return this.ports[this.ports.length - 1];
  }

  /** The object to install as `globalThis.messenger`. */
  api(): typeof messenger {
    const self = this;
    return {
      messages: this.messagesApi,
      folders: this.foldersApi,
      alarms: this.alarmsApi,
      runtime: this.runtimeApi,
      accounts: {
        list: async () =>
          self.options.accounts.map((acc) => ({
            id: acc.id,
            name: acc.name ?? acc.id,
            identities: (acc.identities ?? [{ email: `${acc.id}@example.com` }]).map(
              (identity, i) => ({ id: `${acc.id}-id${i}`, accountId: acc.id, ...identity }),
            ),
            folders: acc.folders.map(function apiFolder(f): messenger.folders.MailFolder {
              return {
                id: f.id,
                name: f.name ?? f.id,
                path: `/${f.id}`,
                accountId: acc.id,
                specialUse: f.specialUse,
                type: f.type,
                subFolders: (f.subFolders ?? []).map(apiFolder),
              } as unknown as messenger.folders.MailFolder;
            }),
          })),
      },
      storage: {
        local: {
          get: async (keys: string | string[]) =>
            Object.fromEntries(
              [keys].flat().filter((k) => k in self.storageData).map((k) => [k, self.storageData[k]]),
            ),
          set: async (values: Record<string, unknown>) => {
            Object.assign(self.storageData, values);
          },
          remove: async (key: string) => {
            delete self.storageData[key];
          },
        },
        onChanged: new Event<[Record<string, unknown>, string]>(),
      },
      tabs: {
        query: async () => [],
        create: async () => ({ id: 1 }),
        update: async () => ({ id: 1 }),
        remove: async () => {},
      },
      mailTabs: {
        query: async () => [],
        create: async (properties?: { displayedFolder?: string | { id?: string } }) => {
          const folder = properties?.displayedFolder;
          self.calls.mailTabFolders.push(typeof folder === "string" ? folder : folder?.id);
          return { id: 2 };
        },
        update: async () => ({ id: 2 }),
        setQuickFilter: async (
          tabId: number,
          properties: messenger.mailTabs._SetQuickFilterProperties,
        ) => {
          self.calls.quickFilters.push({ tabId, properties });
        },
      },
      addressBooks: {
        openUI: async () => ({ id: 3 }),
        list: async (complete = false) => [
          {
            id: "book",
            type: "addressBook",
            name: "Personal Address Book",
            contacts: complete
              ? (self.options.contacts ?? []).map((card, i) => ({
                  id: `card${i}`,
                  parentId: "book",
                  type: "contact",
                  properties: {
                    PrimaryEmail: card.emails[0] ?? null,
                    DisplayName: card.name ?? null,
                    vCard: card.emails.map((email) => `EMAIL:${email}`).join("\r\n"),
                  },
                }))
              : undefined,
          },
        ],
      },
      contacts: {
        getPhoto: async (id: string) => (await served(self.options.contacts?.[Number(id.slice(4))]?.photo)) ?? null,
      },
      permissions: { contains: async () => true, request: async () => true },
      browserAction: { onClicked: new Event<[]>() },
      windows: {
        // One main window, already showing NeoInbox: the page the fake runs
        // in is the inbox, so opening it finds this tab instead of adding one.
        getAll: async () => [
          {
            id: 1,
            type: "normal",
            state: "normal",
            focused: true,
            tabs: [{ id: 1, windowId: 1, index: 0, active: true, url: `${location.origin}/inbox.html` }],
          },
        ],
        create: async (data: messenger.windows._CreateCreateData = {}) => {
          self.calls.createdWindows.push(data);
          return { id: 200 + self.calls.createdWindows.length, type: data.type ?? "normal" };
        },
        remove: async () => {},
        getLastFocused: async () => ({ id: 1, type: "normal" }),
        getCurrent: async () => ({ id: 1, type: "normal" }),
        get: async (windowId: number) => ({ id: windowId, type: "normal", state: "normal" }),
        update: async (windowId: number, info: { focused?: boolean }) => {
          if (info.focused) self.calls.focusedWindows.push(windowId);
          return { id: windowId };
        },
        openDefaultBrowser: async (url: string) => {
          self.calls.openedUrls.push(url);
        },
      },
      compose: {
        beginNew: async (...args: unknown[]) => self.openCompose("new", args),
        beginReply: async (...args: unknown[]) => self.openCompose("reply", args),
        beginForward: async (...args: unknown[]) => self.openCompose("forward", args),
        getComposeDetails: async (tabId: number) => {
          const details = self.composeTabs.get(tabId);
          if (!details) throw new Error(`No compose tab ${tabId}`);
          return { ...details };
        },
        addAttachment: async (tabId: number, attachment: { file: File; name?: string }) => {
          const current = self.composeTabs.get(tabId);
          if (!current) throw new Error(`No compose tab ${tabId}`);
          const attachments = [...(current.attachments ?? []), attachment];
          self.composeTabs.set(tabId, { ...current, attachments });
          return { id: attachments.length, name: attachment.name ?? attachment.file.name, size: attachment.file.size };
        },
        setComposeDetails: async (tabId: number, details: messenger.compose.ComposeDetails) => {
          const current = self.composeTabs.get(tabId);
          if (!current) throw new Error(`No compose tab ${tabId}`);
          self.composeTabs.set(tabId, { ...current, ...details });
        },
        sendMessage: async (tabId: number) => {
          const details = self.composeTabs.get(tabId);
          if (!details) throw new Error(`No compose tab ${tabId}`);
          if (self.failNextSend) {
            const reason = self.failNextSend;
            self.failNextSend = null;
            throw new Error(reason);
          }
          self.calls.sent.push(details);
          self.composeTabs.delete(tabId);
          const sourceId = self.composeSources.get(tabId);
          self.composeSources.delete(tabId);
          setTimeout(() => self.fileSentCopy(tabId, details, sourceId), self.sentCopyDelayMs);
          return { mode: "sendNow", messages: [] };
        },
        onAfterSend: self.onAfterSend,
        onAfterSave: new Event<[unknown, unknown]>(),
        onBeforeSend: new Event<[unknown, unknown]>(),
      },
    } as unknown as typeof messenger;
  }
}

/** Builds a fake and installs it as the global `messenger`. */
export const installFakeMessenger = (options: FakeMessengerOptions): FakeMessenger => {
  const fake = new FakeMessenger(options);
  (globalThis as Record<string, unknown>).messenger = fake.api();
  return fake;
};
