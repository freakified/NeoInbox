import type { Category } from "./types";

/**
 * Per-bundle inbox delivery settings, modeled on Inbox by Gmail:
 * - `bundleInInbox: true` groups messages into a bundle slice in the inbox,
 *   shown either as messages arrive, once a day at 7 AM, or once a week on
 *   Monday at 7 AM.
 * - `bundleInInbox: false` unbundles the category so messages appear
 *   individually in the inbox — unless `skipInbox` is set, which keeps them
 *   out of the inbox entirely (and optionally archives newly arriving mail
 *   in Thunderbird too).
 *
 * Lives in storage.local because both the background (auto-archiving skipped
 * arrivals) and the SPA (stream grouping & drawer) read it.
 */
export const BUNDLE_BEHAVIORS_KEY = "bundleBehaviors";

export type BundleSchedule = "arrive" | "daily" | "weekly";

export interface BundleBehavior {
  bundleInInbox: boolean;
  schedule: BundleSchedule;
  /** When bundleInInbox is false: keep matching messages out of the inbox and auto-archive new arrivals. */
  skipInbox: boolean;
}

export type BundleBehaviorMap = Record<Category, BundleBehavior>;

export const DEFAULT_BUNDLE_BEHAVIOR: BundleBehavior = {
  bundleInInbox: true,
  schedule: "arrive",
  skipInbox: false,
};

/** 7:00 AM local time, matching classic Inbox by Gmail. */
export const BUNDLE_DELIVERY_HOUR = 7;
/** Monday (0 = Sunday … 6 = Saturday), matching classic Inbox by Gmail. */
export const BUNDLE_WEEKLY_DAY = 1;

const isSchedule = (v: unknown): v is BundleSchedule =>
  v === "arrive" || v === "daily" || v === "weekly";

export const isDefaultBundleBehavior = (b: BundleBehavior): boolean =>
  b.bundleInInbox === DEFAULT_BUNDLE_BEHAVIOR.bundleInInbox &&
  b.schedule === DEFAULT_BUNDLE_BEHAVIOR.schedule &&
  b.skipInbox === DEFAULT_BUNDLE_BEHAVIOR.skipInbox;

export const normalizeBundleBehavior = (raw: unknown): BundleBehavior => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_BUNDLE_BEHAVIOR };
  }
  const obj = raw as Record<string, unknown>;
  return {
    bundleInInbox: typeof obj.bundleInInbox === "boolean" ? obj.bundleInInbox : true,
    schedule: isSchedule(obj.schedule) ? obj.schedule : "arrive",
    skipInbox: typeof obj.skipInbox === "boolean" ? obj.skipInbox : false,
  };
};

export const normalizeBundleBehaviorMap = (raw: unknown): BundleBehaviorMap => {
  const out: BundleBehaviorMap = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || key === "personal") continue;
    const normalized = normalizeBundleBehavior(value);
    if (!isDefaultBundleBehavior(normalized)) out[key] = normalized;
  }
  return out;
};

export const getBundleBehavior = (
  map: Readonly<BundleBehaviorMap> | undefined,
  category: Category | null | undefined,
): BundleBehavior => {
  if (!category || category === "personal") return DEFAULT_BUNDLE_BEHAVIOR;
  return map?.[category] ?? DEFAULT_BUNDLE_BEHAVIOR;
};

/**
 * The most recent scheduled delivery boundary at or before `now` (ms).
 * Returns `Infinity` for `"arrive"` since nothing is ever withheld.
 */
export const lastScheduledRelease = (schedule: BundleSchedule, now: number): number => {
  if (schedule === "arrive") return Infinity;
  const d = new Date(now);
  if (schedule === "daily") {
    const today = new Date(d.getFullYear(), d.getMonth(), d.getDate(), BUNDLE_DELIVERY_HOUR, 0, 0, 0);
    if (today.getTime() <= now) return today.getTime();
    today.setDate(today.getDate() - 1);
    return today.getTime();
  }
  // Weekly: most recent Monday at 7:00 AM <= now.
  const daysSinceMonday = (d.getDay() - BUNDLE_WEEKLY_DAY + 7) % 7;
  const monday = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - daysSinceMonday,
    BUNDLE_DELIVERY_HOUR,
    0,
    0,
    0,
  );
  if (monday.getTime() <= now) return monday.getTime();
  monday.setDate(monday.getDate() - 7);
  return monday.getTime();
};

/** The boundary one interval before `releaseAt` (ms). */
export const previousScheduledRelease = (
  schedule: Exclude<BundleSchedule, "arrive">,
  releaseAt: number,
): number => {
  const d = new Date(releaseAt);
  d.setDate(d.getDate() - (schedule === "weekly" ? 7 : 1));
  return d.getTime();
};

/** The next scheduled delivery boundary strictly after `now` (ms), or null for `"arrive"`. */
export const nextScheduledRelease = (schedule: BundleSchedule, now: number): number | null => {
  if (schedule === "arrive") return null;
  const last = lastScheduledRelease(schedule, now);
  const d = new Date(last);
  d.setDate(d.getDate() + (schedule === "weekly" ? 7 : 1));
  return d.getTime();
};

/** Earliest upcoming delivery boundary across all scheduled bundles, or null if none are scheduled. */
export const nextAnyScheduledRelease = (
  map: Readonly<BundleBehaviorMap>,
  now: number,
): number | null => {
  let earliest: number | null = null;
  for (const behavior of Object.values(map)) {
    if (!behavior.bundleInInbox || behavior.schedule === "arrive") continue;
    const next = nextScheduledRelease(behavior.schedule, now);
    if (next !== null && (earliest === null || next < earliest)) earliest = next;
  }
  return earliest;
};

const read = async (): Promise<BundleBehaviorMap> => {
  if (typeof messenger === "undefined") return {};
  const stored = await messenger.storage.local.get(BUNDLE_BEHAVIORS_KEY);
  return normalizeBundleBehaviorMap(stored[BUNDLE_BEHAVIORS_KEY]);
};

export const getBundleBehaviors = (): Promise<BundleBehaviorMap> =>
  read().catch(() => ({}));

export const saveBundleBehaviors = async (map: BundleBehaviorMap): Promise<void> => {
  const normalized = normalizeBundleBehaviorMap(map);
  if (typeof messenger === "undefined") return;
  await messenger.storage.local.set({ [BUNDLE_BEHAVIORS_KEY]: normalized });
};

export const setBundleBehaviorInStorage = async (
  category: Category,
  behavior: BundleBehavior,
): Promise<BundleBehaviorMap> => {
  const current = await getBundleBehaviors();
  const next = { ...current };
  if (isDefaultBundleBehavior(behavior)) delete next[category];
  else next[category] = behavior;
  await saveBundleBehaviors(next);
  return next;
};

export const deleteBundleBehaviorInStorage = async (
  category: Category,
): Promise<BundleBehaviorMap> => {
  const current = await getBundleBehaviors();
  if (!(category in current)) return current;
  const next = { ...current };
  delete next[category];
  await saveBundleBehaviors(next);
  return next;
};
