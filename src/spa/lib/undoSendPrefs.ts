export const UNDO_SEND_KEY = "neoinbox.undoSendSeconds";

export const UNDO_SEND_OPTIONS = [0, 5, 10, 20, 30] as const;
export type UndoSendSeconds = (typeof UNDO_SEND_OPTIONS)[number];

export const DEFAULT_UNDO_SEND_SECONDS: UndoSendSeconds = 5;

const isValidOption = (n: number): n is UndoSendSeconds =>
  (UNDO_SEND_OPTIONS as readonly number[]).includes(n);

export const getUndoSendSeconds = (): UndoSendSeconds => {
  try {
    const raw = localStorage.getItem(UNDO_SEND_KEY);
    if (raw === null) return DEFAULT_UNDO_SEND_SECONDS;
    const parsed = Number(raw);
    return isValidOption(parsed) ? parsed : DEFAULT_UNDO_SEND_SECONDS;
  } catch {
    return DEFAULT_UNDO_SEND_SECONDS;
  }
};

export const setUndoSendSeconds = (seconds: UndoSendSeconds): void => {
  try {
    localStorage.setItem(UNDO_SEND_KEY, String(seconds));
  } catch {
    // Storage unavailable; keep default.
  }
};

export const getUndoSendDelayMs = (): number => getUndoSendSeconds() * 1000;
