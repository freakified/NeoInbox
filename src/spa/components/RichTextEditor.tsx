import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { openExternal } from "../lib/external";
import {
  escapeHtml,
  findUrlAtOffset,
  htmlToPlainText,
  isRichTextBlank,
  normalizeUrl,
  plainUrlHref,
} from "../lib/richText";
import { Icon } from "./Icon";
import dialog from "./NewTripDialog.module.css";
import s from "./RichTextEditor.module.css";

/**
 * The composer's message box: a contentEditable formatted with the browser's
 * own editing commands, with Ctrl/⌘+B/I/U/K handled here. Pastes come in as plain
 * text so mail copied from elsewhere doesn't drag its styling along.
 */
export const RichTextEditor = ({
  editorRef,
  html,
  onChange,
  placeholder,
  onLinkShortcut,
  className,
}: {
  editorRef: RefObject<HTMLDivElement | null>;
  html: string;
  onChange: (next: { html: string; text: string }) => void;
  placeholder: string;
  /** Ctrl+K, ⌘K on a Mac. */
  onLinkShortcut: () => void;
  className?: string;
}) => {
  // The DOM is the source of truth while typing; only push markup in when it
  // changed from outside (a restored draft, a discard's Undo).
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el || el.innerHTML === html) return;
    const target = el as HTMLDivElement & { setHTML?: (input: string) => void };
    if (target.setHTML) {
      target.setHTML(html);
    } else {
      const doc = new DOMParser().parseFromString(html, "text/html");
      el.replaceChildren(...doc.body.childNodes);
    }
  }, [editorRef, html]);

  const emit = () => {
    const el = editorRef.current;
    if (!el) return;
    onChange({ html: el.innerHTML, text: htmlToPlainText(el.innerHTML) });
  };

  return (
    <div
      ref={editorRef}
      className={clsx(s.editor, isRichTextBlank(html) && s.blank, className)}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label="Message"
      data-placeholder={placeholder}
      onInput={emit}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
      }}
      onKeyDown={(e) => {
        if (
          e.key === "Enter" &&
          !e.shiftKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          isOnEmptyQuoteLine(editorRef.current)
        ) {
          e.preventDefault();
          document.execCommand("outdent");
          return;
        }
        if (!(IS_MAC ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return;
        const key = e.key.toLowerCase();
        // Run these ourselves rather than trusting the engine's bindings:
        // Thunderbird's window shortcuts (⌘U is View Source) can claim them first.
        const command = SHORTCUTS[key];
        if (command) {
          e.preventDefault();
          e.stopPropagation();
          document.execCommand(command);
        } else if (key === "k") {
          e.preventDefault();
          e.stopPropagation();
          onLinkShortcut();
        }
      }}
    />
  );
};

const IS_MAC = /Mac/.test(navigator.platform);
const MOD = IS_MAC ? "⌘" : "Ctrl+";

const SHORTCUTS: Record<string, string> = { b: "bold", i: "italic", u: "underline" };

const selectionIn = (editor: HTMLElement | null): Range | null => {
  const sel = window.getSelection();
  if (!editor || !sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  return editor.contains(range.commonAncestorContainer) ? range : null;
};

const linkAt = (editor: HTMLElement | null): HTMLAnchorElement | null => {
  const range = selectionIn(editor);
  const node = range?.startContainer;
  const el = node instanceof Element ? node : node?.parentElement;
  const a = el?.closest("a");
  return a && editor?.contains(a) ? a : null;
};

const blockquoteAt = (editor: HTMLElement | null): HTMLElement | null => {
  const range = selectionIn(editor);
  const node = range?.startContainer;
  const el = node instanceof Element ? node : node?.parentElement;
  const bq = el?.closest("blockquote");
  return bq && editor?.contains(bq) ? (bq as HTMLElement) : null;
};

/** True when a collapsed caret sits on an empty line inside a blockquote. */
const isOnEmptyQuoteLine = (editor: HTMLElement | null): boolean => {
  const range = selectionIn(editor);
  if (!range || !range.collapsed) return false;
  const bq = blockquoteAt(editor);
  if (!bq) return false;
  if (!bq.textContent?.trim()) return true;
  const node = range.startContainer;
  if (node instanceof Element && node !== bq && node.parentElement === bq) {
    return !node.textContent?.trim();
  }
  if (node === bq && range.startOffset > 0) {
    const prev = bq.childNodes[range.startOffset - 1];
    const next = bq.childNodes[range.startOffset];
    const prevIsBr = prev instanceof Element && prev.tagName === "BR";
    const nextIsEndOrBr = !next || (next instanceof Element && next.tagName === "BR");
    return prevIsBr && nextIsEndOrBr;
  }
  return false;
};

const unlinkAnchor = (a: HTMLAnchorElement): void => {
  // Select the whole link so unlink takes all of it, not one character.
  const range = document.createRange();
  range.selectNodeContents(a);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  document.execCommand("unlink");
};

/**
 * Handles the Link button and Ctrl/⌘+K: unlinks an existing link, auto-links a
 * selected plain URL (or one under a collapsed caret), and returns true when
 * handled directly without needing the Insert link dialog.
 */
export const activateLink = (editor: HTMLElement | null): boolean => {
  const a = linkAt(editor);
  if (a) {
    unlinkAnchor(a);
    return true;
  }

  const range = selectionIn(editor);
  const sel = window.getSelection();
  if (!range || !sel) return false;

  if (!range.collapsed) {
    const selected = range.toString();
    const href = plainUrlHref(selected);
    if (!href) return false;
    const trimmed = range.cloneRange();
    if (trimmed.startContainer.nodeType === Node.TEXT_NODE) {
      const lead = selected.length - selected.trimStart().length;
      if (lead > 0) {
        const text = trimmed.startContainer.textContent ?? "";
        trimmed.setStart(trimmed.startContainer, Math.min(trimmed.startOffset + lead, text.length));
      }
    }
    if (trimmed.endContainer.nodeType === Node.TEXT_NODE) {
      const trail = selected.length - selected.trimEnd().length;
      if (trail > 0) {
        trimmed.setEnd(trimmed.endContainer, Math.max(trimmed.endOffset - trail, 0));
      }
    }
    sel.removeAllRanges();
    sel.addRange(trimmed);
    document.execCommand("createLink", false, href);
    return true;
  }

  if (range.startContainer.nodeType === Node.TEXT_NODE) {
    const text = range.startContainer.textContent ?? "";
    const match = findUrlAtOffset(text, range.startOffset);
    if (match) {
      const urlRange = document.createRange();
      urlRange.setStart(range.startContainer, match.start);
      urlRange.setEnd(range.startContainer, match.end);
      sel.removeAllRanges();
      sel.addRange(urlRange);
      document.execCommand("createLink", false, match.href);
      sel.collapseToEnd();
      return true;
    }
  }

  return false;
};

const COMMANDS = [
  { command: "bold", icon: "format_bold", label: `Bold (${MOD}B)` },
  { command: "italic", icon: "format_italic", label: `Italic (${MOD}I)` },
  { command: "underline", icon: "format_underlined", label: `Underline (${MOD}U)` },
  { command: "insertUnorderedList", icon: "format_list_bulleted", label: "Bulleted list" },
  { command: "insertOrderedList", icon: "format_list_numbered", label: "Numbered list" },
] as const;

type Active = Partial<Record<(typeof COMMANDS)[number]["command"] | "quote" | "link", boolean>>;

/**
 * Formatting buttons for a RichTextEditor. They keep focus in the editor
 * (mousedown is swallowed), so they act on the user's selection.
 */
export const FormatBar = ({
  editorRef,
  linking,
  onLinkingChange,
  savedRange,
}: {
  editorRef: RefObject<HTMLDivElement | null>;
  linking: boolean;
  onLinkingChange: (open: boolean) => void;
  /** Where the selection was when the link dialog opened. */
  savedRange: RefObject<Range | null>;
}) => {
  const [active, setActive] = useState<Active>({});
  const [activeAnchor, setActiveAnchor] = useState<HTMLAnchorElement | null>(null);
  const [editingUrl, setEditingUrl] = useState("");

  useEffect(() => {
    const refresh = () => {
      const el = editorRef.current;
      if (!el || document.activeElement !== el || !selectionIn(el)) {
        setActiveAnchor(null);
        return;
      }
      const a = linkAt(el);
      setActiveAnchor(a);
      const next: Active = {
        quote: !!blockquoteAt(el),
        link: !!a,
      };
      for (const { command } of COMMANDS) next[command] = document.queryCommandState(command);
      setActive(next);
    };
    const hidePopover = () => setActiveAnchor(null);
    document.addEventListener("selectionchange", refresh);
    const el = editorRef.current;
    el?.addEventListener("input", refresh);
    el?.addEventListener("focus", refresh);
    el?.addEventListener("blur", hidePopover);
    return () => {
      document.removeEventListener("selectionchange", refresh);
      el?.removeEventListener("input", refresh);
      el?.removeEventListener("focus", refresh);
      el?.removeEventListener("blur", hidePopover);
    };
  }, [editorRef]);

  const restoreSelection = () => {
    const editor = editorRef.current;
    editor?.focus();
    const range = savedRange.current;
    const sel = window.getSelection();
    if (range && sel && editor?.contains(range.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };

  const applyLink = (rawUrl: string, rawText: string) => {
    const trimmedUrl = rawUrl.trim();
    const initialText = savedRange.current?.toString() ?? "";
    setEditingUrl("");
    onLinkingChange(false);
    restoreSelection();
    if (!trimmedUrl) return;
    const href = normalizeUrl(trimmedUrl);
    const trimmedText = rawText.trim();
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || (trimmedText && trimmedText !== initialText)) {
      const label = trimmedText || trimmedUrl;
      document.execCommand(
        "insertHTML",
        false,
        `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`,
      );
    } else {
      document.execCommand("createLink", false, href);
    }
  };

  const cancelLink = () => {
    setEditingUrl("");
    onLinkingChange(false);
    restoreSelection();
  };

  const editAnchor = (a: HTMLAnchorElement) => {
    const range = document.createRange();
    range.selectNode(a);
    savedRange.current = range;
    setEditingUrl(a.getAttribute("href") ?? "");
    onLinkingChange(true);
  };

  const removeAnchor = (a: HTMLAnchorElement) => {
    editorRef.current?.focus();
    unlinkAnchor(a);
    setActiveAnchor(null);
  };

  return (
    <>
      <div className={s.bar} role="toolbar" aria-label="Formatting">
        {COMMANDS.map(({ command, icon, label }) => (
          <button
            key={command}
            type="button"
            className={clsx(s.btn, active[command] && s.btnActive)}
            title={label}
            aria-label={label}
            aria-pressed={!!active[command]}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (!selectionIn(editorRef.current)) editorRef.current?.focus();
              document.execCommand(command);
            }}
          >
            <Icon name={icon} className={s.icon} />
          </button>
        ))}
        <button
          type="button"
          className={clsx(s.btn, active.quote && s.btnActive)}
          title="Quote"
          aria-label="Quote"
          aria-pressed={!!active.quote}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (!selectionIn(editorRef.current)) editorRef.current?.focus();
            if (blockquoteAt(editorRef.current)) {
              document.execCommand("outdent");
            } else {
              document.execCommand("formatBlock", false, "blockquote");
            }
          }}
        >
          <Icon name="format_quote" className={s.icon} />
        </button>
        <button
          type="button"
          className={clsx(s.btn, active.link && s.btnActive)}
          title={active.link ? "Remove link" : `Link (${MOD}K)`}
          aria-label={active.link ? "Remove link" : "Link"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (activateLink(editorRef.current)) return;
            savedRange.current = captureSelection(editorRef.current);
            onLinkingChange(true);
          }}
        >
          <Icon name={active.link ? "link_off" : "link"} className={s.icon} />
        </button>
        <button
          type="button"
          className={s.btn}
          title="Clear formatting"
          aria-label="Clear formatting"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => document.execCommand("removeFormat")}
        >
          <Icon name="format_clear" className={s.icon} />
        </button>
      </div>
      {activeAnchor && !linking && (
        <LinkPopover
          anchor={activeAnchor}
          editorRef={editorRef}
          onChange={() => editAnchor(activeAnchor)}
          onRemove={() => removeAnchor(activeAnchor)}
        />
      )}
      {linking && (
        <LinkDialog
          initialText={savedRange.current?.toString() ?? ""}
          initialUrl={editingUrl}
          onApply={applyLink}
          onCancel={cancelLink}
        />
      )}
    </>
  );
};

const LinkPopover = ({
  anchor,
  editorRef,
  onChange,
  onRemove,
}: {
  anchor: HTMLAnchorElement;
  editorRef: RefObject<HTMLDivElement | null>;
  onChange: () => void;
  onRemove: () => void;
}) => {
  const popRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });
  const href = anchor.getAttribute("href") ?? "";

  useLayoutEffect(() => {
    const update = () => {
      const editor = editorRef.current;
      const pop = popRef.current;
      if (!editor || !pop || !anchor.isConnected) {
        setStyle({ visibility: "hidden" });
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const editorRect = editor.getBoundingClientRect();
      if (rect.bottom < editorRect.top || rect.top > editorRect.bottom) {
        setStyle({ visibility: "hidden" });
        return;
      }
      const margin = 8;
      const gap = 4;
      const popRect = pop.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - gap - margin;
      const above = rect.top - gap - margin;
      const top =
        popRect.height <= below || below >= above
          ? rect.bottom + gap
          : Math.max(margin, rect.top - gap - popRect.height);
      const left = Math.max(
        margin,
        Math.min(rect.left, window.innerWidth - margin - popRect.width),
      );
      setStyle({ top, left });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchor, editorRef, href]);

  if (!href) return null;

  return createPortal(
    <div
      ref={popRef}
      className={s.linkPopover}
      style={style}
      role="toolbar"
      aria-label="Link actions"
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
    >
      <span className={s.linkPopoverLabel}>Go to link:</span>
      <button
        type="button"
        className={s.linkPopoverUrl}
        title={href}
        onClick={() => openExternal(href)}
      >
        {href}
      </button>
      <span className={s.linkPopoverSep} aria-hidden="true" />
      <button type="button" className={s.linkPopoverAction} onClick={onChange}>
        Change
      </button>
      <span className={s.linkPopoverSep} aria-hidden="true" />
      <button type="button" className={s.linkPopoverAction} onClick={onRemove}>
        Remove
      </button>
    </div>,
    document.body,
  );
};

const LinkDialog = ({
  initialText,
  initialUrl = "",
  onApply,
  onCancel,
}: {
  initialText: string;
  initialUrl?: string;
  onApply: (url: string, text: string) => void;
  onCancel: () => void;
}) => {
  const titleId = useId();
  const [text, setText] = useState(initialText);
  const [url, setUrl] = useState(initialUrl);

  const submit = () => {
    if (!url.trim()) return;
    onApply(url, text);
  };

  return createPortal(
    <div
      className={dialog.overlay}
      onClick={(e) => {
        e.stopPropagation();
        onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div
        className={dialog.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // Keep Ctrl/⌘+Enter from bubbling to the composer and sending early.
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            e.stopPropagation();
            submit();
          }
        }}
      >
        <button type="button" className={dialog.closeBtn} onClick={onCancel} aria-label="Close">
          <Icon name="close" className={dialog.closeIcon} />
        </button>
        <h2 id={titleId} className={dialog.title}>
          {initialUrl ? "Edit link" : "Insert link"}
        </h2>
        <div className={s.linkDialogFields}>
          <label className={dialog.field}>
            <span className={dialog.label}>Text to display</span>
            <input
              type="text"
              className={dialog.nameInput}
              placeholder="Optional"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  submit();
                }
              }}
            />
          </label>
          <label className={dialog.field}>
            <span className={dialog.label}>Link to</span>
            <input
              type="text"
              autoFocus
              className={dialog.nameInput}
              placeholder="https://www.example.com"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  submit();
                }
              }}
            />
          </label>
        </div>
        <div className={dialog.actions}>
          <button type="button" className={dialog.actionBtn} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={dialog.primaryBtn}
            disabled={!url.trim()}
            onClick={submit}
          >
            Apply
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/** Captures the editor's selection so the link field can put it back. */
export const captureSelection = (editor: HTMLElement | null): Range | null =>
  selectionIn(editor)?.cloneRange() ?? null;
