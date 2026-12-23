import { clsx } from "clsx";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  getBundleBehavior,
  type BundleBehavior,
  type BundleSchedule,
} from "../../../shared/bundleBehavior";
import { CATEGORIES } from "../../../shared/categories";
import { normalizeRuleValue } from "../../../shared/routeRules";
import type { BuiltinCategory, Category, RouteRuleRecord, Thread } from "../../../shared/types";
import { useBundleBehaviors, useMailStore, useRouteRules } from "../../../store/mailStore";
import { bundleForegroundColor } from "../../lib/bundleColors";
import { useResolvedTheme } from "../../lib/themePrefs";
import { useAnchoredMenu } from "../../lib/useAnchoredMenu";
import { useMenuFocus } from "../../lib/useMenuFocus";
import { Icon } from "../Icon";
import s from "../BundleManagerModal.module.css";
import {
  type RuleType,
  type BundleFormState,
  PRESET_COLORS,
  presetColorName,
  CUSTOM_BUNDLE_ICON_GROUPS,
  CUSTOM_BUNDLE_ICONS,
  EXCLUSIONS,
  rulePlaceholder,
  type RuleBadge,
  threadBadge,
} from "./bundleForm";

const RULE_FILTER_LABEL: Record<RuleType, string> = {
  domain: "Sender domain is",
  email: "Sender email is",
  sender_name: "Sender name contains",
  recipient: "Recipient email is",
  subject_keyword: "Subject contains",
};

const RuleComposer = ({
  ruleType,
  ruleValue,
  thread,
  threadDefaults,
  onRuleTypeChange,
  onRuleValueChange,
  onAddRule,
  onCancel,
  conflict,
}: {
  ruleType: RuleType;
  ruleValue: string;
  thread?: Thread;
  threadDefaults: Record<RuleType, string>;
  onRuleTypeChange: (type: RuleType) => void;
  onRuleValueChange: (value: string) => void;
  onAddRule: () => void;
  onCancel?: () => void;
  conflict?: string;
}) => (
  <div className={s.ruleComposer}>
    {thread && (
      <div className={s.ruleChoices}>
        <RuleChoice active={ruleType === "domain"} disabled={!threadDefaults.domain} label={RULE_FILTER_LABEL.domain} onClick={() => onRuleTypeChange("domain")} />
        <RuleChoice active={ruleType === "email"} disabled={!threadDefaults.email} label={RULE_FILTER_LABEL.email} onClick={() => onRuleTypeChange("email")} />
        <RuleChoice active={ruleType === "sender_name"} disabled={!threadDefaults.sender_name} label={RULE_FILTER_LABEL.sender_name} onClick={() => onRuleTypeChange("sender_name")} />
        <RuleChoice active={ruleType === "recipient"} disabled={!threadDefaults.recipient} label={RULE_FILTER_LABEL.recipient} onClick={() => onRuleTypeChange("recipient")} />
        <RuleChoice active={ruleType === "subject_keyword"} disabled={!threadDefaults.subject_keyword} label={RULE_FILTER_LABEL.subject_keyword} onClick={() => onRuleTypeChange("subject_keyword")} />
      </div>
    )}
    {conflict && (
      <div className={s.ruleConflict}>
        <Icon name="info" className={s.ruleConflictIcon} />
        <span>{conflict}</span>
      </div>
    )}
    <div className={clsx(s.ruleInputRow, thread && s.ruleInputRowSingle)}>
      {!thread && (
        <select
          value={ruleType}
          onChange={(e) => onRuleTypeChange(e.target.value as RuleType)}
          className={s.select}
        >
          <option value="domain">{RULE_FILTER_LABEL.domain}</option>
          <option value="email">{RULE_FILTER_LABEL.email}</option>
          <option value="sender_name">{RULE_FILTER_LABEL.sender_name}</option>
          <option value="recipient">{RULE_FILTER_LABEL.recipient}</option>
          <option value="subject_keyword">{RULE_FILTER_LABEL.subject_keyword}</option>
        </select>
      )}
      <input
        type="text"
        className={s.input}
        value={ruleValue}
        placeholder={rulePlaceholder(ruleType)}
        autoFocus
        onChange={(e) => onRuleValueChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onAddRule();
          else if (e.key === "Escape" && onCancel) {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
      />
    </div>
    <div className={s.ruleInputActions}>
      <button type="button" className={s.primaryBtn} disabled={!normalizeRuleValue(ruleType, ruleValue)} onClick={onAddRule}>
        Add
      </button>
      {onCancel && (
        <button type="button" className={s.textBtn} onClick={onCancel}>
          Cancel
        </button>
      )}
    </div>
  </div>
);

const CollapsibleRuleComposer = ({
  resetKey,
  ruleType,
  ruleValue,
  thread,
  threadDefaults,
  onRuleTypeChange,
  onRuleValueChange,
  onAddRule,
  conflict,
}: {
  resetKey: string;
  ruleType: RuleType;
  ruleValue: string;
  thread?: Thread;
  threadDefaults: Record<RuleType, string>;
  onRuleTypeChange: (type: RuleType) => void;
  onRuleValueChange: (value: string) => void;
  onAddRule: () => void;
  conflict?: string;
}) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [resetKey]);

  if (!open) {
    return (
      <div className={s.addRuleTriggerRow}>
        <button type="button" className={s.primaryBtn} onClick={() => setOpen(true)}>
          Add
        </button>
      </div>
    );
  }

  return (
    <RuleComposer
      ruleType={ruleType}
      ruleValue={ruleValue}
      thread={thread}
      threadDefaults={threadDefaults}
      onRuleTypeChange={onRuleTypeChange}
      onRuleValueChange={onRuleValueChange}
      onAddRule={() => {
        onAddRule();
        setOpen(false);
      }}
      onCancel={() => setOpen(false)}
      conflict={conflict}
    />
  );
};


export const ThreadRouteSummary = ({
  thread,
  matches,
  targetName,
}: {
  thread: Thread;
  matches: readonly RouteRuleRecord[];
  targetName: (target: Category) => string;
}) => {
  const reclassify = useMailStore((st) => st.reclassify);
  const reclassifying = useMailStore((st) => st.reclassifying);
  // The thread prop is a snapshot; read the category live so the banner
  // settles once a reclassify lands.
  const liveCategory = useMailStore((st) => {
    for (const m of thread.messages) {
      const live = st.messagesByKey[m.key];
      if (live) return live.category;
    }
    return thread.category;
  });

  const winner = matches[0];
  const expected = winner && winner.target !== "personal" ? winner.target : null;
  const stale = winner !== undefined && liveCategory !== expected;
  // Only claim the thread predates the rule when the timestamps actually say
  // so; otherwise the rule existed when this mail arrived and classification
  // simply hasn't caught up (or missed), which "Apply now" fixes either way.
  const newestMessageDate = Math.max(0, ...thread.messages.map((m) => m.date));
  const predatesRule = winner !== undefined && newestMessageDate < winner.createdAt;

  const precedence =
    matches.length > 1
      ? `This messaged matched ${matches.length} rules, but only the most specific was applied.`
      : "";
  const text = winner
    ? stale
      ? predatesRule
        ? `This message was routed to this bundle because it matched the rule “${winner.value}” for ${targetName(winner.target)}, which was added after it arrived.${precedence}`
        : `This message was routed to this bundle because it matched the rule “${winner.value}” for ${targetName(winner.target)}, but it hasn't been applied yet.${precedence}`
      : `This message matched the rule “${winner.value}” for ${targetName(winner.target)}.${precedence}`
    : liveCategory
      ? "This message was routed to this bundle because it matched built-in rules."
      : "This message was not routed to any bundle because it didn't match any rules.";
  return (
    <div className={s.threadSummary}>
      <Icon name="info" className={s.threadSummaryIcon} />
      <span>{text}</span>
      {stale && (
        <button
          type="button"
          className={s.threadSummaryAction}
          disabled={reclassifying}
          onClick={() => reclassify(thread.messages.map((m) => m.key))}
        >
          {reclassifying ? "Applying…" : "Apply now"}
        </button>
      )}
    </div>
  );
};

const SCHEDULE_OPTIONS: { value: BundleSchedule; label: string; hint?: string }[] = [
  { value: "arrive", label: "As messages arrive" },
  { value: "daily", label: "Once a day", hint: "7AM" },
  { value: "weekly", label: "Once a week", hint: "Mon, 7AM" },
];

const BundleBehaviorSection = ({ category }: { category: Category }) => {
  const bundleBehaviors = useBundleBehaviors();
  const setBundleBehavior = useMailStore((st) => st.setBundleBehavior);
  const behavior = getBundleBehavior(bundleBehaviors, category);
  const switchLabelId = useId();
  const scheduleName = useId();

  const update = (patch: Partial<BundleBehavior>) => {
    setBundleBehavior(category, { ...behavior, ...patch });
  };

  return (
    <section className={s.section}>
      <div className={s.bundleSwitchRow}>
        <span
          id={switchLabelId}
          className={s.bundleSwitchLabel}
          onClick={() => update({ bundleInInbox: !behavior.bundleInInbox })}
        >
          Bundle messages in the inbox
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={behavior.bundleInInbox}
          aria-labelledby={switchLabelId}
          className={clsx(s.bundleSwitch, behavior.bundleInInbox && s.bundleSwitchOn)}
          onClick={() => update({ bundleInInbox: !behavior.bundleInInbox })}
        >
          <span className={s.bundleSwitchText} aria-hidden="true">
            {behavior.bundleInInbox ? "On" : "Off"}
          </span>
          <span className={s.bundleSwitchThumb} aria-hidden="true" />
        </button>
      </div>

      {behavior.bundleInInbox ? (
        <div className={s.bundleSubPanel}>
          <h4 className={s.sectionTitle}>Show bundle</h4>
          <div className={s.policyChoices}>
            {SCHEDULE_OPTIONS.map((option) => (
              <label className={s.policyChoice} key={option.value}>
                <input
                  type="radio"
                  name={scheduleName}
                  checked={behavior.schedule === option.value}
                  onChange={() => update({ schedule: option.value })}
                  className={s.policyInput}
                />
                <span>
                  {option.label}
                  {option.hint && <span className={s.scheduleHint}>{option.hint}</span>}
                </span>
              </label>
            ))}
          </div>
        </div>
      ) : (
        <div className={s.bundleSubPanel}>
          <label className={clsx(s.policyChoice, s.twoLineChoice)}>
            <input
              type="checkbox"
              checked={behavior.skipInbox}
              onChange={(e) => update({ skipInbox: e.target.checked })}
              className={s.checkInput}
            />
            <span className={s.choiceText}>
              <span>Skip the inbox</span>
              <span className={s.choiceHint}>
                Don&apos;t show this bundle&apos;s email in the Inbox.
              </span>
            </span>
          </label>
          {behavior.skipInbox && (
            <div className={s.skipWarning} role="note">
              <Icon name="warning" className={s.skipWarningIcon} />
              <span>
                <strong className={s.skipWarningTitle}>
                  Messages matching this bundle will be automatically archived.
                </strong>
                This could result in missed emails.
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export const BuiltinBundleEditor = ({
  category,
  ruleType,
  ruleValue,
  thread,
  threadDefaults,
  threadMatches,
  highlightRuleId,
  onRuleTypeChange,
  onRuleValueChange,
  onAddRule,
  conflict,
  settings,
}: {
  category: BuiltinCategory;
  ruleType: RuleType;
  ruleValue: string;
  thread?: Thread;
  threadDefaults: Record<RuleType, string>;
  threadMatches: readonly RouteRuleRecord[];
  highlightRuleId?: string;
  onRuleTypeChange: (type: RuleType) => void;
  onRuleValueChange: (value: string) => void;
  onAddRule: () => void;
  conflict?: string;
  /** This bundle's own settings, shown between its header and its rules. */
  settings?: React.ReactNode;
}) => {
  const meta = category === "personal" ? { ...CATEGORIES.personal, ...EXCLUSIONS } : CATEGORIES[category];
  const theme = useResolvedTheme();
  const routeRules = useRouteRules();
  const deleteRouteRule = useMailStore((st) => st.deleteRouteRule);
  const rules = routeRules.filter((r) => r.target === category);

  return (
    <div className={s.editor}>
      <div className={s.editorHeader}>
        <Icon
          name={meta.icon}
          className={s.editorIcon}
          style={{ color: bundleForegroundColor(meta.color, theme) }}
        />
        <div>
          <h3 className={s.editorTitle}>{meta.name}</h3>
          {category === "personal" && (
            <p className={s.editorDesc}>
              Messages matching the rules added here will never be bundled.
            </p>
          )}
        </div>
      </div>
      {settings}

      <section className={s.section}>
        <h4 className={s.sectionTitle}>Automatically add messages</h4>
        {rules.length === 0 ? (
          <p className={s.emptyText}>
            No custom rules created yet.
          </p>
        ) : (
          <div className={s.ruleList}>
            {rules.map((row) => (
              <RuleRow
                key={row.id}
                rule={row}
                badge={threadBadge(threadMatches, row.id)}
                highlighted={row.id === highlightRuleId}
                onRemove={() => deleteRouteRule(row.id)}
              />
            ))}
          </div>
        )}
        <CollapsibleRuleComposer
          resetKey={category}
          ruleType={ruleType}
          ruleValue={ruleValue}
          thread={thread}
          threadDefaults={threadDefaults}
          onRuleTypeChange={onRuleTypeChange}
          onRuleValueChange={onRuleValueChange}
          onAddRule={onAddRule}
          conflict={conflict}
        />
      </section>

      {category !== "personal" && <BundleBehaviorSection category={category} />}
    </div>
  );
};

const BundleAppearancePicker = ({
  bundleId,
  color,
  icon,
  onColorChange,
  onIconChange,
}: {
  bundleId: string;
  color: string;
  icon: string;
  onColorChange: (color: string) => void;
  onIconChange: (icon: string) => void;
}) => {
  const theme = useResolvedTheme();
  const [open, setOpen] = useState(false);
  const [iconQuery, setIconQuery] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const iconPickerRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  useEffect(() => {
    setOpen(false);
    setIconQuery("");
  }, [bundleId]);

  const normalizedIconQuery = iconQuery.trim().toLowerCase();
  const iconGroups = useMemo(() => {
    const groups = CUSTOM_BUNDLE_ICON_GROUPS.map((group) => ({
      ...group,
      icons: group.icons.filter((name) => {
        if (!normalizedIconQuery) return true;
        const searchable = `${group.label} ${name.replaceAll("_", " ")}`.toLowerCase();
        return searchable.includes(normalizedIconQuery);
      }),
    })).filter((group) => group.icons.length > 0);

    if (!CUSTOM_BUNDLE_ICONS.includes(icon) && icon.includes(normalizedIconQuery)) {
      return [{ label: "Selected", icons: [icon] }, ...groups];
    }
    return groups;
  }, [icon, normalizedIconQuery]);

  const flatIcons = useMemo(
    () => iconGroups.flatMap((group) => group.icons),
    [iconGroups],
  );
  const activeColorIndex = Math.max(0, PRESET_COLORS.indexOf(color));
  const activeIconIndex = Math.max(0, flatIcons.indexOf(icon));

  const menuStyle = useAnchoredMenu(open, triggerRef, popoverRef, iconQuery, "left");
  const focusProps = useMenuFocus({
    open,
    onClose: () => setOpen(false),
    triggerRef,
    menuRef: popoverRef,
    dialog: true,
  });

  // Close when clicking outside the popover or its trigger (including non-focusable areas).
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  const onColorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const swatches = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    const current = swatches.indexOf(document.activeElement as HTMLButtonElement);
    if (current === -1) return;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (current + 1) % swatches.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (current - 1 + swatches.length) % swatches.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = swatches.length - 1;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    const targetColor = PRESET_COLORS[next];
    if (targetColor) onColorChange(targetColor);
    swatches[next]?.focus();
  };

  const onIconGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const container = iconPickerRef.current;
    if (!container) return;
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button[data-icon]"));
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (current === -1) return;

    const currentBtn = buttons[current]!;
    const grid = currentBtn.parentElement;
    const cols = grid ? Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").length) : 1;

    let next: number | null = null;
    if (e.key === "ArrowRight") next = Math.min(buttons.length - 1, current + 1);
    else if (e.key === "ArrowLeft") next = Math.max(0, current - 1);
    else if (e.key === "ArrowDown") next = Math.min(buttons.length - 1, current + cols);
    else if (e.key === "ArrowUp") next = Math.max(0, current - cols);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = buttons.length - 1;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    buttons[next]?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={clsx(s.appearanceTrigger, open && s.appearanceTriggerOpen)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label="Change bundle icon and color"
        title="Change icon and color"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon
          name={icon}
          className={s.editorIcon}
          style={{ color: bundleForegroundColor(color, theme) }}
        />
        <Icon name="arrow_drop_down" className={s.appearanceCaret} />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            id={popoverId}
            role="dialog"
            aria-label="Bundle icon and color"
            className={s.appearanceFlyout}
            style={menuStyle}
            onClick={(e) => e.stopPropagation()}
            {...focusProps}
          >
            <div className={s.appearanceSection}>
              <div className={s.appearanceLabel}>Color</div>
              <div
                className={s.colorGrid}
                role="radiogroup"
                aria-label="Bundle color"
                onKeyDown={onColorKeyDown}
              >
                {PRESET_COLORS.map((swatch, idx) => {
                  const selected = color === swatch;
                  const name = presetColorName(swatch);
                  return (
                    <button
                      key={swatch}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={name}
                      tabIndex={idx === activeColorIndex ? 0 : -1}
                      className={clsx(s.colorSwatch, selected && s.colorSwatchActive)}
                      style={{ backgroundColor: bundleForegroundColor(swatch, theme) }}
                      onClick={() => onColorChange(swatch)}
                      title={name}
                    />
                  );
                })}
              </div>
            </div>

            <div className={s.appearanceDivider} />

            <div className={s.appearanceSection}>
              <div className={s.appearanceLabel}>Icon</div>
              <input
                type="search"
                className={clsx(s.input, s.iconSearch)}
                value={iconQuery}
                placeholder="Search icons"
                aria-label="Search icons"
                onChange={(e) => setIconQuery(e.target.value)}
              />
              <div
                ref={iconPickerRef}
                className={s.iconPicker}
                onKeyDown={onIconGridKeyDown}
              >
                {iconGroups.length === 0 ? (
                  <p className={s.emptyText}>No matching icons.</p>
                ) : (
                  (() => {
                    let flatIdx = 0;
                    return iconGroups.map((group) => (
                      <div key={group.label} className={s.iconGroup}>
                        <div className={s.iconGroupLabel}>{group.label}</div>
                        <div className={s.iconGrid}>
                          {group.icons.map((name) => {
                            const idx = flatIdx++;
                            const selected = icon === name;
                            return (
                              <button
                                key={`${group.label}:${name}`}
                                type="button"
                                data-icon={name}
                                tabIndex={idx === activeIconIndex ? 0 : -1}
                                aria-pressed={selected}
                                className={clsx(s.iconOption, selected && s.iconOptionActive)}
                                onClick={() => onIconChange(name)}
                                title={name.replaceAll("_", " ")}
                                aria-label={`Use ${name.replaceAll("_", " ")} icon`}
                              >
                                <Icon
                                  name={name}
                                  className={s.iconOptionIcon}
                                  style={{
                                    color: selected
                                      ? bundleForegroundColor(color, theme)
                                      : undefined,
                                  }}
                                />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ));
                  })()
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

export const CustomBundleEditor = ({
  form,
  savedName,
  thread,
  ruleType,
  ruleValue,
  threadDefaults,
  threadMatches,
  highlightRuleId,
  onFormChange,
  onRuleTypeChange,
  onRuleValueChange,
  onAddRule,
  onNameCommit,
  onDelete,
  conflict,
}: {
  form: BundleFormState;
  savedName: string;
  thread?: Thread;
  ruleType: RuleType;
  ruleValue: string;
  threadDefaults: Record<RuleType, string>;
  threadMatches: readonly RouteRuleRecord[];
  highlightRuleId?: string;
  onFormChange: (patch: Partial<BundleFormState>) => void;
  onRuleTypeChange: (type: RuleType) => void;
  onRuleValueChange: (value: string) => void;
  onAddRule: () => void;
  onNameCommit: () => void;
  onDelete: () => void;
  conflict?: string;
}) => {
  const routeRules = useRouteRules();
  const deleteRouteRule = useMailStore((st) => st.deleteRouteRule);
  const savedRules = routeRules.filter((r) => r.target === form.id);
  const revertingNameRef = useRef(false);

  return (
    <div className={s.editor}>
      <div className={s.editorHeader}>
        <BundleAppearancePicker
          bundleId={form.id}
          color={form.color}
          icon={form.icon}
          onColorChange={(color) => onFormChange({ color })}
          onIconChange={(icon) => onFormChange({ icon })}
        />
        <input
          type="text"
          className={s.editorTitleInput}
          value={form.name}
          placeholder="Bundle name"
          aria-label="Bundle name"
          onChange={(e) => onFormChange({ name: e.target.value })}
          onBlur={() => {
            if (revertingNameRef.current) {
              revertingNameRef.current = false;
              return;
            }
            onNameCommit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onNameCommit();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              revertingNameRef.current = true;
              onFormChange({ name: savedName });
              e.currentTarget.blur();
            }
          }}
        />
      </div>

      <section className={s.section}>
        <h4 className={s.sectionTitle}>Automatically add messages</h4>
        {savedRules.length === 0 ? (
          <p className={s.emptyText}>No rules yet.</p>
        ) : (
          <div className={s.ruleList}>
            {savedRules.map((row) => (
              <RuleRow
                key={row.id}
                rule={row}
                badge={threadBadge(threadMatches, row.id)}
                highlighted={row.id === highlightRuleId}
                onRemove={() => deleteRouteRule(row.id)}
              />
            ))}
          </div>
        )}
        <CollapsibleRuleComposer
          resetKey={form.id}
          ruleType={ruleType}
          ruleValue={ruleValue}
          thread={thread}
          threadDefaults={threadDefaults}
          onRuleTypeChange={onRuleTypeChange}
          onRuleValueChange={onRuleValueChange}
          onAddRule={onAddRule}
          conflict={conflict}
        />
      </section>

      <BundleBehaviorSection category={form.id} />

      <div className={s.formActions}>
        <button type="button" className={s.deleteBtn} onClick={onDelete}>
          Delete
        </button>
      </div>
    </div>
  );
};

const RuleRow = ({
  rule,
  onRemove,
  badge,
  highlighted,
}: {
  rule: RouteRuleRecord;
  onRemove: () => void;
  badge?: RuleBadge;
  highlighted?: boolean;
}) => {
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: "center" });
  }, [highlighted]);
  return (
    <div ref={rowRef} className={clsx(s.ruleRow, highlighted && s.ruleRowHighlight)}>
      <span className={s.ruleType}>{RULE_FILTER_LABEL[rule.type]}</span>
      <span className={s.ruleValue}>{rule.value}</span>
      {badge === "wins" && (
        <span
          className={clsx(s.ruleBadge, s.ruleBadgeWins)}
          title="Most specific match; decides where this thread goes."
        >
          Matches this thread
        </span>
      )}
      {badge === "outranked" && (
        <span
          className={clsx(s.ruleBadge, s.ruleBadgeOutranked)}
          title="Also matches, but a more specific rule wins."
        >
          Outranked
        </span>
      )}
      <button type="button" className={s.ruleRemove} onClick={onRemove} title="Remove rule" aria-label="Remove rule">
        <Icon name="close" className={s.ruleRemoveIcon} />
      </button>
    </div>
  );
};

const RuleChoice = ({
  active,
  disabled,
  label,
  onClick,
}: {
  active: boolean;
  disabled: boolean;
  label: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    className={active ? s.ruleChoiceActive : s.ruleChoice}
    disabled={disabled}
    onClick={onClick}
  >
    {label}
  </button>
);
