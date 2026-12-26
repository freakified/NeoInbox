import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import {
  addressEmail,
  identityLabel,
  pickIdentity,
  splitAddressList,
} from "../../shared/compose";
import { searchTerms } from "../../store/search";
import { avatarColor, senderInitial, senderName } from "../lib/avatar";
import { useKnownContacts } from "../lib/contacts";
import { useIdentities } from "../lib/identities";
import { sanitizeComposerHtml } from "../lib/richText";
import { contactSuggestions } from "../lib/searchSuggestions";
import { ContactPhoto } from "./ContactPhoto";
import { Highlight, SearchTermsContext } from "./Highlight";
import { Icon } from "./Icon";
import { activateLink, captureSelection, FormatBar, RichTextEditor } from "./RichTextEditor";
import s from "./ComposerForm.module.css";

export interface ComposerValue {
  /** Chosen send-from identity; until the user picks, the form suggests one. */
  identityId?: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  /** The message as plain text, kept in step with `html`. */
  text: string;
  /** The editor's markup, unsanitized; see composerBody. */
  html: string;
  /** Files to attach, handed to Thunderbird's compose window as they are. */
  attachments?: File[];
}

export const emptyComposerValue = (): ComposerValue => ({
  to: [],
  cc: [],
  bcc: [],
  subject: "",
  text: "",
  html: "",
});

/** The message body as a ComposeDraft carries it. */
export const composerBody = (
  v: ComposerValue,
): { text: string; html: string; attachments?: File[] } => ({
  text: v.text,
  html: sanitizeComposerHtml(v.html),
  ...(v.attachments?.length ? { attachments: v.attachments } : {}),
});

/** Images the browser can draw, so they get a thumbnail instead of a chip. */
const isPreviewableImage = (file: File): boolean =>
  /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/.test(file.type);

/** A local object URL for the file, revoked when the chip goes away. */
const useObjectUrl = (file: File, enabled: boolean): string | null => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file, enabled]);
  return url;
};

const AttachmentChip = ({ file, onRemove }: { file: File; onRemove: () => void }) => {
  const image = isPreviewableImage(file);
  const url = useObjectUrl(file, image);
  const remove = (
    <button
      type="button"
      className={image ? s.thumbRemove : s.chipRemove}
      aria-label={`Remove ${file.name}`}
      onClick={onRemove}
    >
      <Icon name="close" className={s.chipRemoveIcon} />
    </button>
  );
  if (image) {
    return (
      <li className={s.thumb} title={`${file.name} (${formatFileSize(file.size)})`}>
        {url && <img className={s.thumbImage} src={url} alt={file.name} />}
        {remove}
      </li>
    );
  }
  return (
    <li className={s.attachment} title={file.name}>
      <Icon name="attach_file" className={s.attachmentIcon} />
      <span className={s.attachmentName}>{file.name}</span>
      <span className={s.attachmentSize}>{formatFileSize(file.size)}</span>
      {remove}
    </li>
  );
};

const formatFileSize = (bytes: number): string =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export const isComposerEmpty = (v: ComposerValue): boolean =>
  !v.text.trim() && !v.subject.trim();

const RecipientField = ({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string[];
  onChange: (next: string[]) => void;
  autoFocus?: boolean;
}) => {
  const [input, setInput] = useState("");
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const listId = useId();
  const fieldRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const contacts = useKnownContacts(300, focused);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const exclude = useMemo(() => new Set(value.map(addressEmail)), [value]);
  const suggestions = useMemo(
    () => (focused && !dismissed ? contactSuggestions(input, contacts, exclude) : []),
    [focused, dismissed, input, contacts, exclude],
  );
  const open = suggestions.length > 0;
  const activeIndex = open ? Math.min(active, suggestions.length - 1) : -1;

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = fieldRef.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!rect || !menu) return;
      const margin = 8;
      const gap = 2;
      const height = menu.scrollHeight + menu.offsetHeight - menu.clientHeight;
      const below = window.innerHeight - rect.bottom - gap - margin;
      const above = rect.top - gap - margin;
      const placeBelow = height <= below || below >= above;
      const top = placeBelow
        ? rect.bottom + gap
        : Math.max(margin, rect.top - gap - Math.min(height, above));
      const maxHeight = Math.max(120, placeBelow ? below : above);
      const width = Math.min(Math.max(rect.width, 260), window.innerWidth - 2 * margin);
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - margin - width));
      setMenuStyle({ top, left, width, maxHeight });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, suggestions.length, value.length]);

  const commit = (raw: string): boolean => {
    const added = splitAddressList(raw).filter((a) => addressEmail(a).includes("@"));
    if (!added.length) return false;
    const have = new Set(value.map(addressEmail));
    onChange([...value, ...added.filter((a) => !have.has(addressEmail(a)))]);
    setInput("");
    setActive(0);
    setDismissed(false);
    return true;
  };

  return (
    <div ref={fieldRef} className={s.field} onClick={() => inputRef.current?.focus()}>
      <span className={s.fieldLabel}>{label}</span>
      <div className={s.chips}>
        {value.map((raw) => (
          <span key={raw} className={s.chip} title={raw}>
            {senderName(raw) || addressEmail(raw)}
            <button
              type="button"
              className={s.chipRemove}
              aria-label={`Remove ${raw}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange(value.filter((v) => v !== raw));
              }}
            >
              <Icon name="close" className={s.chipRemoveIcon} />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          className={s.chipInput}
          value={input}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          aria-label={label}
          onFocus={() => setFocused(true)}
          onChange={(e) => {
            const next = e.target.value;
            if (/[,;]$/.test(next)) {
              if (!commit(next.slice(0, -1))) setInput(next.slice(0, -1));
              return;
            }
            setInput(next);
            setActive(0);
            setDismissed(false);
          }}
          onKeyDown={(e) => {
            if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setActive((i) => (i + step + suggestions.length) % suggestions.length);
            } else if (open && e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setDismissed(true);
            } else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.altKey) {
              if (open && activeIndex >= 0) {
                e.preventDefault();
                commit(suggestions[activeIndex]!.address);
              } else if (input.trim()) {
                e.preventDefault();
                commit(input);
              }
            } else if (e.key === "Tab" && !e.shiftKey && open && activeIndex >= 0) {
              commit(suggestions[activeIndex]!.address);
            } else if (e.key === "Backspace" && !input && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={() => {
            setFocused(false);
            setDismissed(false);
            if (input.trim()) commit(input);
          }}
        />
      </div>
      {open &&
        createPortal(
          <SearchTermsContext.Provider value={searchTerms(input)}>
            <ul
              ref={menuRef}
              id={listId}
              className={s.suggestions}
              style={menuStyle}
              role="listbox"
              aria-label={`${label} suggestions`}
            >
              {suggestions.map((item, i) => (
                <li
                  key={item.email}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  className={clsx(s.suggestion, i === activeIndex && s.suggestionActive)}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={(e) => {
                    e.stopPropagation();
                    commit(item.address);
                  }}
                >
                  <span
                    className={s.suggestionAvatar}
                    style={{ backgroundColor: avatarColor(item.name || item.email) }}
                  >
                    <ContactPhoto address={item.address}>{senderInitial(item.address)}</ContactPhoto>
                  </span>
                  <span className={s.suggestionPrimary}>
                    <Highlight text={item.name || item.email} />
                  </span>
                  {item.name && (
                    <span className={s.suggestionSecondary}>
                      <Highlight text={item.email} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </SearchTermsContext.Provider>,
          document.body,
        )}
    </div>
  );
};

const AddressSummary = ({ label, addresses }: { label: string; addresses: string[] }) =>
  addresses.length ? (
    <>
      <span className={s.summaryLabel}>{label}</span>
      <span className={s.summaryNames}>
        {addresses.map((raw) => senderName(raw) || addressEmail(raw)).join(", ")}
      </span>
    </>
  ) : null;

/**
 * The fields and actions shared by the in-thread reply and the floating new
 * message panel. Basic formatting (bold, lists, links) goes along as HTML;
 * Thunderbird does the rest.
 *
 * With `onPopOut` a pop-out button sits at the top right; the in-thread
 * reply uses it to move into the floating panel.
 *
 * With `compactAddresses` the From/To/Cc fields start folded into one line
 * that reads like a message header ("Me to Priya, Bob"); clicking it opens
 * the fields. Mail with nobody to send to yet (a forward) starts open.
 */
export const ComposerForm = ({
  value,
  onChange,
  showSubject,
  leading,
  avatar,
  compactAddresses,
  foldAddresses,
  fill,
  onPopOut,
  identityContext,
  placeholder = "Write your message",
  focus = "text",
  onSubmit,
  onDiscard,
  onCollapse,
}: {
  value: ComposerValue;
  onChange: (next: ComposerValue) => void;
  showSubject?: boolean;
  /** Sits left of the address line, e.g. the reply/forward menu. */
  leading?: ReactNode;
  /** Show the sending identity's avatar, like a message in the thread. */
  avatar?: boolean;
  compactAddresses?: boolean;
  /**
   * Inbox's new-message fields: just To, with From and Cc behind a chevron
   * at its end (Cc stays out once it has someone in it).
   */
  foldAddresses?: boolean;
  /** Fill the host's height, the message growing and the toolbar at the bottom. */
  fill?: boolean;
  /** Shows the pop-out button; the floating panel keeps its own in the title bar. */
  onPopOut?: () => void;
  /** What the default From is chosen from (see pickIdentity). */
  identityContext?: { accountId?: string; addresses?: readonly string[] };
  placeholder?: string;
  focus?: "to" | "text";
  /** `send` false means "open it in Thunderbird to finish". */
  onSubmit: (send: boolean, identityId: string | undefined) => void;
  onDiscard: () => void;
  /** Escape: put the composer away without losing what's written. */
  onCollapse?: () => void;
}) => {
  const [showCc, setShowCc] = useState(value.cc.length > 0);
  const [showBcc, setShowBcc] = useState(value.bcc.length > 0);
  const [moreFields, setMoreFields] = useState(value.cc.length > 0 || value.bcc.length > 0);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const attachments = value.attachments ?? [];
  const addFiles = (files: FileList | null) => {
    if (files?.length) onChange({ ...value, attachments: [...attachments, ...files] });
  };
  const [fieldsOpen, setFieldsOpen] = useState(!compactAddresses);
  /** Cc/Bcc was opened by hand (not prefilled), so it should take the cursor. */
  const [ccRequested, setCcRequested] = useState(false);
  const [bccRequested, setBccRequested] = useState(false);
  const textRef = useRef<HTMLDivElement>(null);
  const [linking, setLinking] = useState(false);
  const linkRange = useRef<Range | null>(null);
  const identities = useIdentities();
  const identityId =
    (value.identityId && identities.some((i) => i.id === value.identityId)
      ? value.identityId
      : pickIdentity(identities, identityContext)?.id) ?? value.identityId;
  const identity = identities.find((i) => i.id === identityId);
  const fromName = identity?.name || identity?.email || "Me";
  const hasRecipients = value.to.length + value.cc.length + value.bcc.length > 0;
  const showFields = fieldsOpen || !hasRecipients;

  useEffect(() => {
    if (value.cc.length) setShowCc(true);
  }, [value.cc.length]);

  useEffect(() => {
    if (value.bcc.length) setShowBcc(true);
  }, [value.bcc.length]);

  useEffect(() => {
    const el = textRef.current;
    if (focus !== "text" || !el) return;
    el.focus();
    // Pick up where a restored reply or draft left off, not at its start.
    if (el.childNodes.length) window.getSelection()?.selectAllChildren(el);
    window.getSelection()?.collapseToEnd();
  }, [focus]);

  const primary = () => {
    if (!hasRecipients) return;
    onSubmit(true, identityId);
  };

  const fromField = identities.length > 1 && (
    <label className={s.field}>
      <span className={s.fieldLabel}>From</span>
      <select
        className={s.fromSelect}
        value={identityId ?? ""}
        onChange={(e) => onChange({ ...value, identityId: e.target.value })}
      >
        {identities.map((identity) => (
          <option key={identity.id} value={identity.id}>
            {identityLabel(identity)}
          </option>
        ))}
      </select>
    </label>
  );
  const ccRow = foldAddresses ? moreFields || value.cc.length > 0 : showCc;
  const bccRow = foldAddresses ? moreFields || value.bcc.length > 0 : showBcc;

  const fields = (
    <div className={clsx(s.fields, foldAddresses && !ccRow && !bccRow && !moreFields && s.fieldsSolo)}>
      {!foldAddresses && fromField}
      <div className={s.recipients}>
        <RecipientField
          label="To"
          value={value.to}
          onChange={(to) => onChange({ ...value, to })}
          autoFocus={focus === "to" || (compactAddresses && fieldsOpen)}
        />
        {ccRow && (
          <RecipientField
            label="Cc"
            value={value.cc}
            onChange={(cc) => onChange({ ...value, cc })}
            autoFocus={ccRequested}
          />
        )}
        {bccRow && (
          <RecipientField
            label="Bcc"
            value={value.bcc}
            onChange={(bcc) => onChange({ ...value, bcc })}
            autoFocus={bccRequested}
          />
        )}
        {foldAddresses ? (
          <button
            type="button"
            className={s.foldToggle}
            aria-expanded={moreFields}
            title={moreFields ? "Fewer fields" : "Cc, Bcc and From"}
            onClick={() => setMoreFields((open) => !open)}
          >
            <Icon name={moreFields ? "expand_less" : "expand_more"} className={s.iconBtnIcon} />
          </button>
        ) : (
          (!showCc || !showBcc) && (
            <div className={s.ccToggles}>
              {!showCc && (
                <button
                  type="button"
                  className={s.ccToggle}
                  onClick={() => {
                    setShowCc(true);
                    setCcRequested(true);
                  }}
                >
                  Cc
                </button>
              )}
              {!showBcc && (
                <button
                  type="button"
                  className={s.ccToggle}
                  onClick={() => {
                    setShowBcc(true);
                    setBccRequested(true);
                  }}
                >
                  Bcc
                </button>
              )}
            </div>
          )
        )}
      </div>
      {foldAddresses && moreFields && fromField}
    </div>
  );

  const summary = (
    <button
      type="button"
      className={s.summary}
      onClick={() => setFieldsOpen(true)}
      title="Edit sender and recipients"
    >
      <span className={s.summaryFrom}>{fromName}</span>
      <AddressSummary label="to" addresses={value.to} />
      <AddressSummary label="cc" addresses={value.cc} />
      <AddressSummary label="bcc" addresses={value.bcc} />
      <Icon name="unfold_more" className={s.summaryExpand} />
    </button>
  );

  return (
    <div
      className={clsx(
        s.form,
        avatar && s.formWithAvatar,
        fill && s.formFill,
        dragging && s.formDragging,
      )}
      onClick={(e) => e.stopPropagation()}
      // Files dropped anywhere on the composer attach, like Inbox.
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          primary();
        } else if (e.key === "Escape" && onCollapse) {
          e.preventDefault();
          e.stopPropagation();
          onCollapse();
        }
      }}
    >
      {avatar && (
        <div className={s.avatar} style={{ backgroundColor: avatarColor(fromName) }}>
          <ContactPhoto address={identity?.email} self>{senderInitial(fromName)}</ContactPhoto>
        </div>
      )}
      <div className={s.main}>
        <div className={clsx(s.headerRow, showFields && s.headerRowOpen)}>
          {leading}
          {showFields ? fields : summary}
          {compactAddresses && showFields && hasRecipients && (
            <button
              type="button"
              className={s.collapseBtn}
              onClick={() => setFieldsOpen(false)}
              title="Collapse sender and recipients"
            >
              <Icon name="unfold_less" className={s.iconBtnIcon} />
            </button>
          )}
          {onPopOut && (
            <button
              type="button"
              className={s.popOutBtn}
              onClick={onPopOut}
              title="Pop out"
              aria-label="Pop out"
            >
              <Icon name="open_in_new" className={s.iconBtnIcon} />
            </button>
          )}
        </div>
        {showSubject && (
          <input
            className={s.subject}
            placeholder="Subject"
            aria-label="Subject"
            value={value.subject}
            onChange={(e) => onChange({ ...value, subject: e.target.value })}
          />
        )}
        <RichTextEditor
          editorRef={textRef}
          html={value.html}
          placeholder={placeholder}
          className={fill ? s.editorFill : undefined}
          onChange={(body) => onChange({ ...value, ...body })}
          onLinkShortcut={() => {
            if (activateLink(textRef.current)) return;
            linkRange.current = captureSelection(textRef.current);
            setLinking(true);
          }}
        />
        {attachments.length > 0 && (
          <ul className={s.attachments} aria-label="Attachments">
            {attachments.map((file, i) => (
              <AttachmentChip
                key={`${file.name}-${i}`}
                file={file}
                onRemove={() =>
                  onChange({ ...value, attachments: attachments.filter((_, j) => j !== i) })
                }
              />
            ))}
          </ul>
        )}
        <div className={s.actions}>
          <button
            type="button"
            className={s.sendBtn}
            disabled={!hasRecipients}
            onClick={primary}
            title="Send (Ctrl+Enter)"
          >
            Send
          </button>
          <button
            type="button"
            className={s.iconBtn}
            onClick={() => fileRef.current?.click()}
            title="Attach files"
          >
            <Icon name="attach_file" className={s.iconBtnIcon} />
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles(e.target.files);
              // Picking the same file again should still fire.
              e.target.value = "";
            }}
          />
          <FormatBar
            editorRef={textRef}
            linking={linking}
            onLinkingChange={setLinking}
            savedRange={linkRange}
          />
          <span className={s.spacer} />
          <button type="button" className={s.iconBtn} onClick={onDiscard} title="Discard">
            <Icon name="delete" className={s.iconBtnIcon} />
          </button>
        </div>
      </div>
    </div>
  );
};
