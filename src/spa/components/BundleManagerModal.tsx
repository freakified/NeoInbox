import { clsx } from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CATEGORIES, getCategoryMeta } from "../../shared/categories";
import { findRouteRule, matchingRouteRules, normalizeRuleValue, routeMatchInputFromMessage } from "../../shared/routeRules";
import { suggestRuleType } from "../../shared/ruleSuggestion";
import { parseRecipientEmails, parseSender } from "../../shared/senders";
import type { BuiltinCategory, Category, Thread } from "../../shared/types";
import { useCustomBundles, useMailStore, useRouteRules } from "../../store/mailStore";
import { useAccounts } from "../lib/accounts";
import { bundleForegroundColor } from "../lib/bundleColors";
import { useResolvedTheme } from "../lib/themePrefs";
import { Icon } from "./Icon";
import s from "./BundleManagerModal.module.css";
import {
  type RuleType,
  type SelectedBundle,
  type SelectedPane,
  type BundleFormState,
  BUNDLE_CATEGORIES,
  DEFAULT_CUSTOM_BUNDLE_COLOR,
  EXCLUSIONS,
  newCustomBundleRecord,
  paneKey,
} from "./settings/bundleForm";
import { AccountsSettings } from "./settings/AccountsSettings";
import { GeneralSettings } from "./settings/GeneralSettings";
import { AdvancedSettings } from "./settings/AdvancedSettings";
import { ArchiveSettings } from "./settings/ArchiveSettings";
import { PrivacySettings } from "./settings/PrivacySettings";
import { TranslationSettings } from "./settings/TranslationSettings";
import { TripSettings, TripsToggle } from "./settings/TripSettings";
import { TRIP_COLOR } from "./TripSliceRow";
import { BuiltinBundleEditor, CustomBundleEditor, ThreadRouteSummary } from "./settings/BundleEditors";

/** Trips and Travel are one slot; open whichever the setting shows. */
const paneForTrips = (pane: SelectedPane, tripsEnabled: boolean): SelectedPane => {
  if (tripsEnabled && pane.kind === "builtin" && pane.id === "travel") return { kind: "trips" };
  if (!tripsEnabled && pane.kind === "trips") return { kind: "builtin", id: "travel" };
  return pane;
};

export const BundleManagerModal = ({
  onClose,
  thread,
  initialCategory,
  highlightRuleId,
  initialPane,
}: {
  onClose: () => void;
  initialPane?: "general" | "accounts" | "privacy" | "translation" | "advanced" | "archive" | "trips";
  thread?: Thread;
  initialCategory?: Category | null;
  highlightRuleId?: string;
}) => {
  const accounts = useAccounts();
  const customBundles = useCustomBundles();
  const routeRules = useRouteRules();
  const setRouteRule = useMailStore((st) => st.setRouteRule);
  const setCustomBundle = useMailStore((st) => st.setCustomBundle);
  const deleteCustomBundle = useMailStore((st) => st.deleteCustomBundle);
  const notify = useMailStore((st) => st.notify);
  const tripsEnabled = useMailStore((st) => st.tripsEnabled);

  const firstMessage = thread?.messages[0];
  const liveThreadCategory = useMailStore((st) => {
    if (!thread) return null;
    for (const m of thread.messages) {
      const live = st.messagesByKey[m.key];
      if (live) return live.category;
    }
    return thread.category;
  });
  const theme = useResolvedTheme();
  const sender = useMemo(
    () => parseSender(firstMessage?.author ?? ""),
    [firstMessage?.author],
  );
  const recipientEmails = useMemo(
    () => parseRecipientEmails(firstMessage?.recipients, firstMessage?.ccList),
    [firstMessage?.recipients, firstMessage?.ccList],
  );
  /** Every rule matching this thread, winner first; drives badges and the summary. */
  const threadMatches = useMemo(
    () =>
      thread
        ? matchingRouteRules(
            routeRules,
            routeMatchInputFromMessage({
              author: firstMessage?.author ?? "",
              subject: thread.subject,
              recipients: firstMessage?.recipients,
              ccList: firstMessage?.ccList,
            }),
          )
        : [],
    [thread, firstMessage, routeRules],
  );
  const threadRuleDefaults: Record<RuleType, string> = {
    domain: sender.domain,
    email: sender.email,
    sender_name: sender.name,
    recipient: recipientEmails[0] ?? "",
    subject_keyword: thread?.subject ?? "",
  };
  const initialRuleType: RuleType = sender.domain
    ? suggestRuleType(sender.domain)
    : sender.email
      ? "email"
      : "subject_keyword";
  const initialRuleValue = thread ? normalizeRuleValue(initialRuleType, threadRuleDefaults[initialRuleType]) : "";

  const initialSelected = (): SelectedBundle => {
    if (initialCategory && BUNDLE_CATEGORIES.includes(initialCategory as BuiltinCategory)) {
      return { kind: "builtin", id: initialCategory as BuiltinCategory };
    }
    if (initialCategory && customBundles.some((b) => b.id === initialCategory)) {
      return { kind: "custom", id: initialCategory };
    }
    return { kind: "builtin", id: thread ? "personal" : "updates" };
  };

  const requestedPane: SelectedPane = initialPane
    ? { kind: initialPane }
    : thread || initialCategory
      ? initialSelected()
      : { kind: "general" };
  const selectedAtOpen = paneForTrips(requestedPane, tripsEnabled);
  const initialForm = (): BundleFormState | null => {
    if (selectedAtOpen.kind === "custom") {
      const bundle = customBundles.find((b) => b.id === selectedAtOpen.id);
      if (bundle) {
        return {
          id: bundle.id,
          name: bundle.name,
          color: bundle.color,
          icon: bundle.icon,
          order: bundle.order,
        };
      }
    }
    return null;
  };

  const [selected, setSelected] = useState<SelectedPane>(selectedAtOpen);
  const [form, setForm] = useState<BundleFormState | null>(initialForm);
  const [ruleType, setRuleType] = useState<RuleType>(initialRuleType);
  const [ruleValue, setRuleValue] = useState(initialRuleValue);
  const [addingBundle, setAddingBundle] = useState(false);
  const [newBundleName, setNewBundleName] = useState("");
  const newBundleInputRef = useRef<HTMLInputElement>(null);
  const cancelAddRef = useRef(false);

  const selectedCustom = selected.kind === "custom"
    ? customBundles.find((b) => b.id === selected.id) ?? null
    : null;

  useEffect(() => {
    if (!addingBundle) return;
    newBundleInputRef.current?.focus();
    newBundleInputRef.current?.scrollIntoView({ block: "nearest" });
  }, [addingBundle]);

  /**
   * An existing bundle saves as it's edited: color and icon on click, the
   * name once typing stops (blur, Enter, or leaving the pane). Reads the
   * store directly, since leaving can run from an unmount.
   */
  const saveBundle = (f: BundleFormState) => {
    const name = f.name.trim();
    const current = useMailStore.getState().customBundles.find((b) => b.id === f.id);
    if (!name || !current) return;
    if (current.name === name && current.color === f.color && current.icon === f.icon) return;
    setCustomBundle({ ...current, name, color: f.color, icon: f.icon });
  };

  const commitName = () => {
    if (selected.kind !== "custom" || !form) return;
    // A cleared name isn't saved; put the saved one back.
    if (!form.name.trim() && selectedCustom) setForm((prev) => (prev ? { ...prev, name: selectedCustom.name } : prev));
    else saveBundle(form);
  };

  // Escape or a click outside closes Settings without blurring the name field.
  const pendingName = useRef<BundleFormState | null>(null);
  pendingName.current = selected.kind === "custom" ? form : null;
  useEffect(() => () => {
    if (pendingName.current) saveBundle(pendingName.current);
  }, []);

  const isThreadBundle = (target: Category | null): boolean => {
    if (!thread || !target) return false;
    const current: Category = liveThreadCategory ?? "personal";
    const winnerTarget = threadMatches[0]?.target ?? null;
    return target === current || target === winnerTarget;
  };

  const canSeedFromThread = (target: Category | null): boolean =>
    isThreadBundle(target) || (!!thread && !!target && target === initialCategory);

  const choose = (next: SelectedPane) => {
    setSelected(next);
    const nextTarget: Category | null =
      next.kind === "builtin" ? next.id : next.kind === "custom" ? next.id : null;
    if (canSeedFromThread(nextTarget)) {
      setRuleType(initialRuleType);
      setRuleValue(initialRuleValue);
    } else {
      setRuleValue("");
    }
    if (next.kind === "custom") {
      const bundle = customBundles.find((b) => b.id === next.id);
      if (bundle) {
        setForm({
          id: bundle.id,
          name: bundle.name,
          color: bundle.color,
          icon: bundle.icon,
          order: bundle.order,
        });
      }
    } else {
      setForm(null);
    }
  };

  const startAddingBundle = () => {
    cancelAddRef.current = false;
    if (addingBundle) {
      newBundleInputRef.current?.focus();
      return;
    }
    setNewBundleName("");
    setAddingBundle(true);
  };

  const cancelAddingBundle = () => {
    cancelAddRef.current = true;
    setAddingBundle(false);
    setNewBundleName("");
  };

  const commitNewBundle = () => {
    if (cancelAddRef.current) {
      cancelAddRef.current = false;
      return;
    }
    cancelAddRef.current = true;
    const trimmed = newBundleName.trim();
    setAddingBundle(false);
    setNewBundleName("");
    if (!trimmed) return;
    const bundle = newCustomBundleRecord(trimmed, 10 + customBundles.length);
    setCustomBundle(bundle);
    notify(`Created ${bundle.name}`);
    setSelected({ kind: "custom", id: bundle.id });
    setForm({
      id: bundle.id,
      name: bundle.name,
      color: bundle.color,
      icon: bundle.icon,
      order: bundle.order,
    });
  };

  const targetName = (target: Category): string => getCategoryMeta(target, customBundles).name;

  /** The destination the composer's rules would go to; null on non-bundle panes. */
  const selectedTarget: Category | null =
    selected.kind === "builtin" ? selected.id : selected.kind === "custom" ? selected.id : null;

  const composerValue = normalizeRuleValue(ruleType, ruleValue);
  const composerConflict = composerValue
    ? findRouteRule(routeRules, ruleType, composerValue)
    : undefined;
  const conflictNote =
    composerConflict && composerConflict.target !== selectedTarget
      ? `Currently routed to ${targetName(composerConflict.target)}; adding moves it here.`
      : undefined;

  const removeCustom = () => {
    if (!selectedCustom) return;
    deleteCustomBundle(selectedCustom.id);
    notify(`Deleted ${selectedCustom.name}`);
    setSelected({ kind: "builtin", id: "updates" });
    setForm(null);
  };

  const updateForm = (patch: Partial<BundleFormState>) => {
    if (!form) return;
    const next = { ...form, ...patch };
    setForm(next);
    if (selected.kind === "custom" && !("name" in patch)) saveBundle(next);
  };

  const addRule = () => {
    const value = normalizeRuleValue(ruleType, ruleValue);
    if (!value || !selectedTarget) return;
    const previous = findRouteRule(routeRules, ruleType, value);
    const name = targetName(selectedTarget);
    if (previous?.target === selectedTarget) {
      notify(`${value} is already routed to ${name}`);
      return;
    }
    setRouteRule({
      id: crypto.randomUUID(),
      target: selectedTarget,
      type: ruleType,
      value,
      createdAt: Date.now(),
    });
    notify(
      previous
        ? `Moved ${value} from ${targetName(previous.target)} to ${name}`
        : `Rule added to ${name}`,
    );
    setRuleValue(canSeedFromThread(selectedTarget) ? normalizeRuleValue(ruleType, threadRuleDefaults[ruleType]) : "");
  };

  const setThreadRule = (type: RuleType) => {
    setRuleType(type);
    setRuleValue(canSeedFromThread(selectedTarget) ? threadRuleDefaults[type] : "");
  };

  // The Trips pane and the Travel bundle swap places as trips turn on and off.
  const onTripsToggle = (enabled: boolean) =>
    setSelected(enabled ? { kind: "trips" } : { kind: "builtin", id: "travel" });
  const travelRuleCount = routeRules.filter((r) => r.target === "travel").length;

  const exclusionCount = routeRules.filter((r) => r.target === "personal").length;

  // Escape closes Settings, but only while it's the topmost dialog: one
  // stacked over it (a rule prompt) gets the key instead.
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const dialogs = document.querySelectorAll('[role="dialog"]:not([aria-hidden="true"])');
      if (dialogs[dialogs.length - 1] !== dialogRef.current) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const modal = (
    <div
      className={s.overlay}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={s.dialog}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={s.head}>
          <h2 className={s.title}>NeoInbox Settings</h2>
          <button type="button" className={s.closeBtn} onClick={onClose} aria-label="Close">
            <Icon name="close" className={s.closeIcon} />
          </button>
        </div>

        <div className={s.body}>
          <aside className={s.sidebar}>
            <button
              type="button"
              className={clsx(s.bundleNavItem, paneKey(selected) === "general" && s.bundleNavItemActive)}
              onClick={() => choose({ kind: "general" })}
            >
              <Icon name="settings" className={s.navIcon} />
              <span className={s.navName}>General</span>
            </button>
            {accounts.length > 1 && (
              <button
                type="button"
                className={clsx(s.bundleNavItem, paneKey(selected) === "accounts" && s.bundleNavItemActive)}
                onClick={() => choose({ kind: "accounts" })}
              >
                <Icon name="account_circle" className={s.navIcon} />
                <span className={s.navName}>Accounts</span>
              </button>
            )}
            <button
              type="button"
              className={clsx(s.bundleNavItem, paneKey(selected) === "privacy" && s.bundleNavItemActive)}
              onClick={() => choose({ kind: "privacy" })}
            >
              <Icon name="shield" className={s.navIcon} />
              <span className={s.navName}>Privacy</span>
            </button>
            <button
              type="button"
              className={clsx(s.bundleNavItem, paneKey(selected) === "translation" && s.bundleNavItemActive)}
              onClick={() => choose({ kind: "translation" })}
            >
              <Icon name="translate" className={s.navIcon} />
              <span className={s.navName}>Translation</span>
            </button>

            <div className={s.sideSectionLabel}>
              Bundles
              <button
                type="button"
                className={clsx(s.sideAddBtn, addingBundle && s.sideAddBtnActive)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={startAddingBundle}
                title="New bundle"
                aria-label="New bundle"
              >
                <Icon name="add" className={s.sideAddIcon} />
              </button>
            </div>
            {/* First, as in the drawer. */}
            {tripsEnabled ? (
              <button
                type="button"
                className={clsx(s.bundleNavItem, paneKey(selected) === "trips" && s.bundleNavItemActive)}
                onClick={() => choose({ kind: "trips" })}
              >
                <Icon
                  name="travel"
                  className={s.navIcon}
                  style={{ color: bundleForegroundColor(TRIP_COLOR, theme) }}
                />
                <span className={s.navName}>Trips</span>
              </button>
            ) : (
              <button
                type="button"
                className={clsx(s.bundleNavItem, paneKey(selected) === "builtin:travel" && s.bundleNavItemActive)}
                onClick={() => choose({ kind: "builtin", id: "travel" })}
              >
                <Icon
                  name={CATEGORIES.travel.icon}
                  className={s.navIcon}
                  style={{ color: bundleForegroundColor(CATEGORIES.travel.color, theme) }}
                />
                <span className={s.navName}>{CATEGORIES.travel.name}</span>
                {travelRuleCount > 0 && <span className={s.navCount}>{travelRuleCount}</span>}
              </button>
            )}
            {BUNDLE_CATEGORIES.filter((cat) => cat !== "personal" && cat !== "travel").map((cat) => {
              const meta = CATEGORIES[cat];
              const selectedKey = paneKey(selected);
              const count = routeRules.filter((r) => r.target === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  className={clsx(s.bundleNavItem, selectedKey === `builtin:${cat}` && s.bundleNavItemActive)}
                  onClick={() => choose({ kind: "builtin", id: cat })}
                >
                  <Icon
                    name={meta.icon}
                    className={s.navIcon}
                    style={{ color: bundleForegroundColor(meta.color, theme) }}
                  />
                  <span className={s.navName}>{meta.name}</span>
                  {count > 0 && <span className={s.navCount}>{count}</span>}
                </button>
              );
            })}
            {customBundles.map((bundle) => {
              const meta = getCategoryMeta(bundle.id, customBundles);
              return (
                <button
                  key={bundle.id}
                  type="button"
                  className={clsx(s.bundleNavItem, paneKey(selected) === `custom:${bundle.id}` && s.bundleNavItemActive)}
                  onClick={() => choose({ kind: "custom", id: bundle.id })}
                >
                  <Icon
                    name={meta.icon}
                    className={s.navIcon}
                    style={{ color: bundleForegroundColor(meta.color, theme) }}
                  />
                  <span className={s.navName}>{meta.name}</span>
                  <span className={s.navCount}>{routeRules.filter((r) => r.target === bundle.id).length}</span>
                </button>
              );
            })}
            {addingBundle && (
              <div className={s.inlineAddRow}>
                <Icon
                  name="label"
                  className={s.navIcon}
                  style={{ color: bundleForegroundColor(DEFAULT_CUSTOM_BUNDLE_COLOR, theme) }}
                />
                <input
                  ref={newBundleInputRef}
                  type="text"
                  className={s.inlineAddInput}
                  value={newBundleName}
                  placeholder="Bundle name"
                  aria-label="New bundle name"
                  onChange={(e) => setNewBundleName(e.target.value)}
                  onBlur={commitNewBundle}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitNewBundle();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      cancelAddingBundle();
                    }
                  }}
                />
              </div>
            )}
            {(exclusionCount > 0 || paneKey(selected) === "builtin:personal") && (
              <button
                type="button"
                className={clsx(s.bundleNavItem, paneKey(selected) === "builtin:personal" && s.bundleNavItemActive)}
                onClick={() => choose({ kind: "builtin", id: "personal" })}
              >
                <Icon name={EXCLUSIONS.icon} className={s.navIcon} />
                <span className={s.navName}>{EXCLUSIONS.name}</span>
                {exclusionCount > 0 && <span className={s.navCount}>{exclusionCount}</span>}
              </button>
            )}

            <div className={s.sideDivider} />
            <button
              type="button"
              className={clsx(s.bundleNavItem, paneKey(selected) === "archive" && s.bundleNavItemActive)}
              onClick={() => choose({ kind: "archive" })}
            >
              <Icon name="archive" className={s.navIcon} />
              <span className={s.navName}>Older mail</span>
            </button>
            <button
              type="button"
              className={clsx(s.bundleNavItem, paneKey(selected) === "advanced" && s.bundleNavItemActive)}
              onClick={() => choose({ kind: "advanced" })}
            >
              <Icon name="tune" className={s.navIcon} />
              <span className={s.navName}>Advanced</span>
            </button>
          </aside>

          <main className={s.content}>
            {selected.kind === "general" ? (
              <GeneralSettings />
            ) : selected.kind === "accounts" ? (
              <AccountsSettings accounts={accounts} />
            ) : selected.kind === "advanced" ? (
              <AdvancedSettings />
            ) : selected.kind === "privacy" ? (
              <PrivacySettings />
            ) : selected.kind === "translation" ? (
              <TranslationSettings />
            ) : selected.kind === "archive" ? (
              <ArchiveSettings />
            ) : selected.kind === "trips" ? (
              <TripSettings onToggle={onTripsToggle} />
            ) : (
              <>
                {thread && isThreadBundle(selectedTarget) && (
                  <ThreadRouteSummary
                    thread={thread}
                    matches={threadMatches}
                    targetName={targetName}
                  />
                )}
                {selected.kind === "builtin" ? (
                  <BuiltinBundleEditor
                    category={selected.id}
                    ruleType={ruleType}
                    ruleValue={ruleValue}
                    threadMatches={threadMatches}
                    highlightRuleId={highlightRuleId}
                    onRuleTypeChange={setThreadRule}
                    onRuleValueChange={setRuleValue}
                    onAddRule={addRule}
                    conflict={conflictNote}
                    settings={
                      selected.id === "travel" ? <TripsToggle onChange={onTripsToggle} /> : undefined
                    }
                  />
                ) : form ? (
                  <CustomBundleEditor
                    form={form}
                    savedName={selectedCustom?.name ?? form.name}
                    ruleType={ruleType}
                    ruleValue={ruleValue}
                    threadMatches={threadMatches}
                    highlightRuleId={highlightRuleId}
                    onFormChange={updateForm}
                    onRuleTypeChange={setThreadRule}
                    onRuleValueChange={setRuleValue}
                    onAddRule={addRule}
                    onNameCommit={commitName}
                    onDelete={removeCustom}
                    conflict={conflictNote}
                  />
                ) : null}
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
};
