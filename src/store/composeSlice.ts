import type { ComposeDraft } from "../shared/compose";
import { getUndoSendDelayMs } from "../spa/lib/undoSendPrefs";
import { send } from "./portClient";
import type { MailStore, PendingReply, StoreGet, StoreSet, ToastRecord } from "./storeTypes";
import { commitUndoToast, nextToastId, TOAST_LIMIT } from "./toastsSlice";

let composeSeq = 0;
export interface PendingComposeEntry {
  toastId: string | null;
  /** Undo-send already showed "Sent" during the delay, so skip a second confirmation toast. */
  quietOnSent?: boolean;
}

/** In-flight compose commands → how to update toasts when they end. */
export const pendingCompose = new Map<string, PendingComposeEntry>();

interface QueuedSend {
  requestId: string;
  toastId: string;
  draft: ComposeDraft;
  timer: ReturnType<typeof setTimeout>;
  onUndo: () => void;
}

/** Sends waiting out the Undo Send window before being handed to Thunderbird. */
export const queuedSends = new Map<string, QueuedSend>();

let unloadInstalled = false;
const ensureUnloadFlush = (): void => {
  if (unloadInstalled || typeof window === "undefined") return;
  unloadInstalled = true;
  window.addEventListener("beforeunload", () => {
    for (const queued of queuedSends.values()) {
      clearTimeout(queued.timer);
      send({ type: "compose", requestId: queued.requestId, draft: queued.draft, send: true });
    }
    queuedSends.clear();
  });
};

/** Hands a queued send to Thunderbird right now (timer expired or toast dismissed). */
export const commitQueuedSend = (
  get: StoreGet,
  set: StoreSet,
  requestId: string,
): void => {
  const queued = queuedSends.get(requestId);
  if (!queued) return;
  clearTimeout(queued.timer);
  queuedSends.delete(requestId);
  pendingCompose.set(requestId, { toastId: null, quietOnSent: true });
  set({ toasts: get().toasts.filter((t) => t.id !== queued.toastId) });
  send({ type: "compose", requestId, draft: queued.draft, send: true });
};

/** Cancels a queued send before Thunderbird ever sees it, and reopens the draft. */
export const cancelQueuedSend = (
  get: StoreGet,
  set: StoreSet,
  requestId: string,
): void => {
  const queued = queuedSends.get(requestId);
  if (!queued) return;
  clearTimeout(queued.timer);
  queuedSends.delete(requestId);
  set({
    toasts: get().toasts.filter((t) => t.id !== queued.toastId),
    pendingReplies: get().pendingReplies.filter((r) => r.requestId !== requestId),
  });
  queued.onUndo();
};

/**
 * How long a sent reply waits for its Sent copy before it's dropped anyway —
 * an account that keeps no Sent folder (or one we don't sync) never brings it.
 */
export const PENDING_REPLY_TIMEOUT_MS = 60_000;
export const pendingReplyTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const composeSlice = (
  set: StoreSet,
  get: StoreGet,
): Pick<
  MailStore,
  | "startNewMessage"
  | "clearNewMessageRequest"
  | "composeMessage"
  | "settlePendingReply"
  | "popOutReply"
  | "clearPoppedReply"
> => ({
  startNewMessage: (prefill) => set({ newMessageRequest: { ...prefill, key: Date.now() } }),
  clearNewMessageRequest: () => set({ newMessageRequest: null }),
  popOutReply: (reply) => set({ poppedReply: { ...reply, key: Date.now() } }),
  clearPoppedReply: () => set({ poppedReply: null }),
  composeMessage: (draft, sendNow, pending, onUndo) => {
    const requestId = `c${++composeSeq}-${Date.now()}`;
    const undoDelayMs = sendNow && onUndo ? getUndoSendDelayMs() : 0;

    if (sendNow && onUndo && undoDelayMs > 0) {
      ensureUnloadFlush();
      const toastId = nextToastId();
      const toast: ToastRecord = {
        id: toastId,
        message: "Sent",
        undoSend: { requestId },
      };
      const allToasts = [...get().toasts, toast];
      const newToasts = allToasts.slice(-TOAST_LIMIT);
      for (const dropped of allToasts.slice(0, allToasts.length - TOAST_LIMIT)) {
        if (dropped.undo) commitUndoToast(get, set, dropped.id);
        else if (dropped.undoSend) commitQueuedSend(get, set, dropped.undoSend.requestId);
      }
      if (pending) {
        const reply: PendingReply = { ...pending, requestId, date: Date.now(), status: "sent" };
        set({ toasts: newToasts, pendingReplies: [...get().pendingReplies, reply] });
      } else {
        set({ toasts: newToasts });
      }
      const timer = setTimeout(() => commitQueuedSend(get, set, requestId), undoDelayMs);
      queuedSends.set(requestId, { requestId, toastId, draft, timer, onUndo });
      return;
    }

    let toastId: string | null = null;
    if (sendNow) {
      const toast: ToastRecord = { id: nextToastId(), message: "Sending…" };
      toastId = toast.id;
      set({ toasts: [...get().toasts, toast].slice(-TOAST_LIMIT) });
      if (pending) {
        const reply: PendingReply = { ...pending, requestId, date: Date.now(), status: "sending" };
        set({ pendingReplies: [...get().pendingReplies, reply] });
      }
    }
    pendingCompose.set(requestId, { toastId });
    send({ type: "compose", requestId, draft, send: sendNow });
  },
  settlePendingReply: (requestId) => {
    const timer = pendingReplyTimers.get(requestId);
    if (timer !== undefined) clearTimeout(timer);
    pendingReplyTimers.delete(requestId);
    const rest = get().pendingReplies.filter((r) => r.requestId !== requestId);
    if (rest.length !== get().pendingReplies.length) set({ pendingReplies: rest });
  },
});
