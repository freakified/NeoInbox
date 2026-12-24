import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import type { Category, SnoozeWakeAt, Thread } from "../../shared/types";
import { getCategoryMeta } from "../../shared/categories";
import { useCustomBundles, useMailStore } from "../../store/mailStore";
import { senderName } from "../lib/avatar";
import { bundleForegroundColor } from "../lib/bundleColors";
import { countNewThreads, getBundleSeenAt, markBundleSeen, useBundleSeenAt } from "../lib/bundleSeen";
import { groupByBucket } from "../lib/dateBucket";
import { overlayIsOpen } from "../lib/overlays";
import { keepFocusAfterRowRemoval } from "../lib/rowNavigation";
import { useSelectionActive } from "../lib/selection";
import { formatSnoozeToastTime } from "../lib/snoozePresets";
import { useResolvedTheme } from "../lib/themePrefs";
import { focusToggleAfterChange } from "../lib/toggleFocus";
import { useAnchoredMenu } from "../lib/useAnchoredMenu";
import { useMenuFocus } from "../lib/useMenuFocus";
import { useBulkActions } from "./BulkActionConfirm";
import { Icon } from "./Icon";
import { MessageAttachments, collectAttachments } from "./MessageAttachments";
import { ParcelCards, bundleHighlights } from "./ParcelCards";
import { ExpandableRegion, MotionRow, MotionSurface } from "./Motion";
import { RowGroup } from "./RowGroup";
import { RowHeader } from "./RowHeader";
import { SnoozeMenuContent } from "./SnoozeMenu";
import { ThreadRow } from "./ThreadRow";
import strip from "./ActionStrip.module.css";
import menu from "./BundleMenu.module.css";
import snoozeStyles from "./SnoozeMenu.module.css";
import s from "./BundleSliceRow.module.css";

export const BundleSliceRow = ({
  bundleKey,
  category,
  threads,
  isOpen,
  onToggle,
  openThreadId,
  onOpenThreadChange,
}: {
  bundleKey: string;
  category: Category;
  threads: Thread[];
  isOpen: boolean;
  onToggle: (key: string) => void;
  openThreadId?: string | null;
  onOpenThreadChange?: (id: string | null) => void;
}) => {
  const customBundles = useCustomBundles();
  const theme = useResolvedTheme();
  const meta = getCategoryMeta(category, customBundles);
  const bundleColor = bundleForegroundColor(meta.color, theme);
  const { doneMessages, trashMessages } = useBulkActions();
  const openBundleSettings = useMailStore((st) => st.openBundleSettings);
  const moveToInboxThread = useMailStore((st) => st.moveToInboxThread);
  const snoozeThread = useMailStore((st) => st.snoozeThread);
  const notify = useMailStore((st) => st.notify);
  const selecting = useSelectionActive();

  const seenAt = useBundleSeenAt(bundleKey);
  const newCount = countNewThreads(threads, seenAt);

  // Opening the bundle sees what's in it, as does closing it again, so mail
  // that lands while it's open isn't flagged afterwards. A bundle never seen
  // before starts from now rather than calling its whole backlog new.
  useEffect(() => {
    if (isOpen || getBundleSeenAt(bundleKey) === null) markBundleSeen(bundleKey);
    if (!isOpen) return;
    return () => markBundleSeen(bundleKey);
  }, [isOpen, bundleKey]);

  const threadCountLabel = threads.length > 25 ? "(25+)" : `(${threads.length})`;
  const senderNames = threads
    .slice(0, 3)
    .map((t) => {
      const last = t.messages[t.messages.length - 1];
      return last ? senderName(last.author) : "";
    })
    .filter(Boolean);
  const previewContent = threads
    .slice(0, 10)
    .map((t, idx) => {
      const last = t.messages[t.messages.length - 1];
      const name = last ? senderName(last.author) : "";
      if (!name) return null;
      return (
        <span key={t.id} className={clsx(t.unreadCount > 0 && s.unreadSender)}>
          {idx > 0 && ", "}
          {name}
        </span>
      );
    })
    .filter(Boolean);

  const preview = (
    <>
      {newCount > 0 && (
        <span
          className={s.newTag}
          style={{ "--bundle-color": bundleColor } as React.CSSProperties}
        >
          {newCount} new
        </span>
      )}
      <span className={s.previewList}>{previewContent}</span>
    </>
  );
  const attachmentRefs = collectAttachments(threads.flatMap((t) => t.messages));
  const attachments = attachmentRefs.length > 0 && (
    <MessageAttachments attachments={attachmentRefs} compact limit={3} />
  );
  const highlights = bundleHighlights(threads);

  const [localOpenThreadId, setLocalOpenThreadId] = useState<string | null>(null);
  const activeOpenThreadId = openThreadId !== undefined ? openThreadId : localOpenThreadId;
  const setOpenThreadId = onOpenThreadChange ?? setLocalOpenThreadId;

  useEffect(() => {
    if (!isOpen) {
      setOpenThreadId(null);
    }
  }, [isOpen, setOpenThreadId]);

  const toggleThread = (id: string) =>
    setOpenThreadId(activeOpenThreadId === id ? null : id);
  const toggleBundle = () => {
    focusToggleAfterChange(bundleKey);
    onToggle(bundleKey);
  };
  const id = useId();
  const bodyId = `${id}-body`;

  const allMessages = threads.flatMap((t) => t.messages);
  const inboxThreads = threads.filter((t) => t.messages.some((m) => m.origin === "inbox"));
  const inboxKeys = inboxThreads.flatMap((t) =>
    t.messages.filter((m) => m.origin === "inbox").map((m) => m.key),
  );
  const doneKeys = allMessages.filter((m) => m.origin === "done").map((m) => m.key);
  const isDone = doneKeys.length > 0 && inboxKeys.length === 0;
  const allKeys = allMessages.map((m) => m.key);

  const handleDoneAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    doneMessages(inboxKeys, inboxThreads.length);
  };

  const handleMoveToInbox = (e: React.MouseEvent) => {
    e.stopPropagation();
    moveToInboxThread(doneKeys);
    notify("Moved back to inbox");
  };

  const handleTrashAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    trashMessages(allKeys, threads.length);
  };

  const handleSnoozeAll = (wakeAt: SnoozeWakeAt) => {
    snoozeThread(inboxKeys, wakeAt);
    notify(
      `Snoozed ${inboxThreads.length} ${inboxThreads.length === 1 ? "conversation" : "conversations"} until ${formatSnoozeToastTime(wakeAt)}`,
    );
  };

  const handleOpenSettings = () => {
    openBundleSettings({ category });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (overlayIsOpen()) return;

    const run = (enabled: boolean, action: () => void) => {
      if (!enabled) return;
      e.preventDefault();
      keepFocusAfterRowRemoval();
      action();
    };

    if (e.key === "e") run(inboxKeys.length > 0, () => doneMessages(inboxKeys, inboxThreads.length));
    else if (e.key === "#") run(allKeys.length > 0, () => trashMessages(allKeys, threads.length));
  };

  return (
    <MotionRow
      data-row
      data-row-key={bundleKey}
      className={clsx(s.slice, isOpen && s.sliceOpen)}
      role="listitem"
      onClick={(e) => {
        if (!isOpen || !activeOpenThreadId) return;

        const target = e.target as HTMLElement;
        if (
          target.closest("[data-expanded-thread]") ||
          target.closest("[data-thread-row]")
        ) {
          return;
        }

        focusToggleAfterChange(`thread:${activeOpenThreadId}`);
        setOpenThreadId(null);
      }}
    >
      {!isOpen && (
        <RowHeader
          leading={
            <div className={s.iconWrap}>
              <Icon name={meta.icon} className={s.iconSized} style={{ color: bundleColor }} />
            </div>
          }
          primary={
            <>
              <span style={{ color: bundleColor }} className={s.bundleName}>
                {meta.name}
              </span>
              <span className={s.threadCount}>{threadCountLabel}</span>
            </>
          }
          secondary={preview}
          trailing={
            highlights.length > 0 || attachmentRefs.length > 0 ? (
              <>
                {highlights.length > 0 ? (
                  // Attachments share the cards' line rather than wrapping below.
                  <ParcelCards parcels={highlights}>
                    {attachments}
                  </ParcelCards>
                ) : (
                  attachments
                )}
              </>
            ) : undefined
          }
          // "Forums(5)" reads as one word; say what the count is.
          label={[
            meta.name,
            threads.length > 25
              ? "more than 25 conversations"
              : `${threads.length} ${threads.length === 1 ? "conversation" : "conversations"}`,
            newCount > 0 && `${newCount} new`,
            senderNames.join(", "),
          ].filter(Boolean).join(", ")}
          onClick={toggleBundle}
          onKeyDown={onKeyDown}
          expanded={false}
          toggleKey={bundleKey}
          actionStrip={
            selecting ? undefined : (
              <div className={strip.strip} onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  title="Trash (#)"
                  aria-label="Trash"
                  aria-keyshortcuts="#"
                  onClick={handleTrashAll}
                  className={strip.btn}
                >
                  <Icon name="delete" className={clsx(strip.iconBase, strip.iconMuted)} />
                </button>
                {inboxKeys.length > 0 && (
                  <button
                    type="button"
                    title="Done (e)"
                    aria-label="Done"
                    aria-keyshortcuts="e"
                    onClick={handleDoneAll}
                    className={strip.btn}
                  >
                    <Icon name="check" className={clsx(strip.iconBase, strip.iconMuted)} />
                  </button>
                )}
                {isDone && (
                  <button
                    type="button"
                    title="Move to inbox"
                    aria-label="Move to inbox"
                    onClick={handleMoveToInbox}
                    className={strip.btn}
                  >
                    <Icon name="check" className={clsx(strip.iconBase, strip.iconDone)} />
                  </button>
                )}
                <BundleOverflowMenu
                  onSettings={handleOpenSettings}
                  onSnooze={inboxKeys.length > 0 ? handleSnoozeAll : undefined}
                  triggerClassName={menu.trigger}
                  iconClassName={menu.triggerIcon}
                />
              </div>
            )
          }
        />
      )}

      {isOpen && (
        <div
          className={s.openHeader}
          onClick={(e) => {
            e.stopPropagation();
            toggleBundle();
          }}
          onKeyDown={onKeyDown}
        >
          <h3 className={s.bundleHeading}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleBundle();
              }}
              className={s.bundleTitle}
              style={{ color: bundleColor }}
              data-row-header=""
              data-row-toggle={bundleKey}
              aria-expanded={true}
              aria-controls={bodyId}
            >
              {meta.name}
            </button>
          </h3>
          <div className={s.actions} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={handleOpenSettings}
              title="Bundle settings"
              aria-label="Bundle settings"
              className={s.actionBtn}
            >
              <Icon name="settings" className={s.actionIcon} />
            </button>
            <button
              type="button"
              onClick={handleTrashAll}
              title="Trash (#)"
              aria-label="Trash"
              aria-keyshortcuts="#"
              className={s.actionBtn}
            >
              <Icon name="delete" className={s.actionIcon} />
            </button>
            {inboxKeys.length > 0 && (
              <button
                type="button"
                onClick={handleDoneAll}
                title="Done (e)"
                aria-label="Done"
                aria-keyshortcuts="e"
                className={s.actionBtn}
              >
                <Icon name="check" className={s.actionIcon} />
              </button>
            )}
            {isDone && (
              <button
                type="button"
                onClick={handleMoveToInbox}
                title="Move to inbox"
                aria-label="Move to inbox"
                className={s.actionBtn}
              >
                <Icon name="check" className={clsx(s.actionIcon, s.actionIconDone)} />
              </button>
            )}
            <BundleOverflowMenu
              onSnooze={inboxKeys.length > 0 ? handleSnoozeAll : undefined}
              triggerClassName={s.actionBtn}
              iconClassName={s.actionIcon}
            />
          </div>
        </div>
      )}

      <ExpandableRegion
        id={bodyId}
        isOpen={isOpen}
        className={s.expandBody}
        innerClassName={s.expandInner}
      >
        {groupByBucket(threads, (t) => t.latestDate).map(
          ({ label, items }, bucketIdx) => {
            const expandedIdx = activeOpenThreadId
              ? items.findIndex((t) => t.id === activeOpenThreadId)
              : -1;
            const bucketKey = `${category}-${label}`;
            const labelId = `${id}-bucket-${bucketIdx}`;

            return (
              <div key={label}>
                <div className={s.bucketHeader}>
                  <h4 id={labelId} className={s.bucketLabel}>{label}</h4>
                </div>
                <div role="list" aria-labelledby={labelId} className={s.bucketRows}>
                  {expandedIdx >= 0 ? (
                    <>
                      {expandedIdx > 0 && (
                        <RowGroup layoutId={`${bucketKey}-before`} className={clsx(s.innerRows, s.rowsBeforeOpen)}>
                          {items.slice(0, expandedIdx).map((t) => (
                            <ThreadRow
                              key={t.id}
                              thread={t}
                              isExpanded={false}
                              onToggle={() => toggleThread(t.id)}
                            />
                          ))}
                        </RowGroup>
                      )}
                      <MotionSurface key={items[expandedIdx]!.id} className={s.expandedThread} data-expanded-thread>
                        <ThreadRow
                          key={items[expandedIdx]!.id}
                          thread={items[expandedIdx]!}
                          isExpanded={true}
                          onToggle={() => toggleThread(items[expandedIdx]!.id)}
                          headingLevel={5}
                        />
                      </MotionSurface>
                      {expandedIdx < items.length - 1 && (
                        <RowGroup layoutId={`${bucketKey}-after`} className={clsx(s.innerRows, s.rowsAfterOpen)}>
                          {items.slice(expandedIdx + 1).map((t) => (
                            <ThreadRow
                              key={t.id}
                              thread={t}
                              isExpanded={false}
                              onToggle={() => toggleThread(t.id)}
                            />
                          ))}
                        </RowGroup>
                      )}
                    </>
                  ) : (
                    <RowGroup className={s.innerRows}>
                      {items.map((t) => (
                        <ThreadRow
                          key={t.id}
                          thread={t}
                          isExpanded={activeOpenThreadId === t.id}
                          onToggle={() => toggleThread(t.id)}
                        />
                      ))}
                    </RowGroup>
                  )}
                </div>
              </div>
            );
          },
        )}
      </ExpandableRegion>
    </MotionRow>
  );
};

const BundleOverflowMenu = ({
  onSettings,
  onSnooze,
  triggerClassName,
  iconClassName,
}: {
  onSettings?: () => void;
  onSnooze?: (wakeAt: SnoozeWakeAt) => void;
  triggerClassName?: string;
  iconClassName?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"root" | "snooze" | "pick">("root");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    setView("root");
  };
  const menuStyle = useAnchoredMenu(open, triggerRef, menuRef, view);
  const menuFocus = useMenuFocus({
    open,
    onClose: close,
    triggerRef,
    menuRef,
    dialog: view === "pick",
    layoutKey: view,
  });

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open]);

  if (!onSettings && !onSnooze) return null;

  const panelStyle: React.CSSProperties =
    view === "root"
      ? menuStyle
      : { ...menuStyle, width: "min(320px, calc(100vw - 32px))" };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        title="More actions"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        className={triggerClassName}
        onClick={(e) => {
          e.stopPropagation();
          if (open) close();
          else {
            setView("root");
            setOpen(true);
          }
        }}
      >
        <Icon name="more_vert" className={iconClassName} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className={view === "root" ? menu.menu : snoozeStyles.dropdown}
            style={panelStyle}
            role={view === "pick" ? "dialog" : "menu"}
            aria-label={
              view === "root"
                ? "More actions"
                : view === "pick"
                  ? "Pick date & time"
                  : "Snooze until"
            }
            onClick={(e) => e.stopPropagation()}
            {...menuFocus}
          >
            {view === "root" ? (
              <>
                {onSnooze && (
                  <button
                    type="button"
                    className={menu.menuItem}
                    role="menuitem"
                    onClick={() => setView("snooze")}
                  >
                    <Icon
                      name="schedule"
                      className={menu.menuIcon}
                      style={{ fontVariationSettings: "'FILL' 0" }}
                    />
                    <span className={menu.menuItemLabel}>Snooze</span>
                    <Icon name="chevron_right" className={menu.menuChevron} />
                  </button>
                )}
                {onSettings && (
                  <button
                    type="button"
                    className={menu.menuItem}
                    role="menuitem"
                    onClick={() => {
                      close();
                      onSettings();
                    }}
                  >
                    <Icon name="settings" className={menu.menuIcon} />
                    <span className={menu.menuItemLabel}>Bundle settings</span>
                  </button>
                )}
              </>
            ) : (
              <SnoozeMenuContent
                picking={view === "pick"}
                onPickingChange={(picking) => setView(picking ? "pick" : "snooze")}
                onBack={() => setView("root")}
                onChoose={(wakeAt) => {
                  close();
                  onSnooze?.(wakeAt);
                }}
              />
            )}
          </div>,
          document.body,
        )}
    </>
  );
};
