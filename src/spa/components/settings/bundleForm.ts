import { CATEGORIES } from "../../../shared/categories";
import { normalizeRuleValue } from "../../../shared/routeRules";
import type { BuiltinCategory, CustomBundleRecord, RouteRuleRecord, RouteRuleType } from "../../../shared/types";
import { findMd1Hue, MD1 } from "../../lib/md1Palette";

export type RuleType = RouteRuleType;
export type SelectedBundle = { kind: "builtin"; id: BuiltinCategory } | { kind: "custom"; id: string };
export type SelectedPane =
  | { kind: "general" }
  | { kind: "accounts" }
  | { kind: "advanced" }
  | { kind: "privacy" }
  | { kind: "translation" }
  | { kind: "trips" }
  | { kind: "archive" }
  | SelectedBundle;

export interface BundleFormState {
  id: string;
  name: string;
  color: string;
  icon: string;
  order: number;
}

/**
 * Includes "personal" (the unbundled Inbox), sorted last, so its rules stay
 * manageable; settings shows it as Exclusions.
 */
export const BUNDLE_CATEGORIES = Object.entries(CATEGORIES)
  .sort(([, a], [, b]) => a.order - b.order)
  .map(([cat]) => cat as BuiltinCategory);

/** How settings presents "personal": rules there keep mail out of bundles. */
export const EXCLUSIONS = { name: "Unbundled", icon: "inbox" };

/**
 * 18 official MD1 hues in spec order (excluding plain Grey so the picker forms
 * two even rows of 9). Uses 500 by default and steps down to 600/700 for hues
 * whose 500 swatch is too pale on white surfaces.
 */
export const PRESET_COLORS: readonly string[] = [
  MD1.red[500],
  MD1.pink[500],
  MD1.purple[500],
  MD1.deepPurple[500],
  MD1.indigo[500],
  MD1.blue[500],
  MD1.lightBlue[500],
  MD1.cyan[500],
  MD1.teal[500],
  MD1.green[500],
  MD1.lightGreen[600],
  MD1.lime[700],
  MD1.yellow[700],
  MD1.amber[600],
  MD1.orange[600],
  MD1.deepOrange[500],
  MD1.brown[500],
  MD1.blueGrey[500],
];

export const DEFAULT_CUSTOM_BUNDLE_COLOR: string = MD1.blue[500];

export const presetColorName = (hex: string): string => findMd1Hue(hex)?.name ?? hex;

export const CUSTOM_BUNDLE_ICON_GROUPS = [
  {
    label: "General",
    icons: [
      "label", "label_important", "local_offer", "sell", "flag", "bookmark", "bookmarks", "star", "grade",
      "favorite", "push_pin", "keep", "priority_high", "bolt", "auto_awesome", "category", "dashboard",
      "widgets", "folder", "folder_open", "folder_special", "topic", "inventory_2", "archive", "history",
      "schedule", "alarm", "timer", "hourglass_empty", "event", "calendar_month", "today", "date_range",
      "upcoming", "verified", "new_releases", "workspace_premium", "military_tech", "trophy", "emoji_events",
      "lightbulb", "tips_and_updates", "diamond", "crown", "tag", "pin", "info", "help",
    ],
  },
  {
    label: "Mail & Alerts",
    icons: [
      "inbox", "mail", "drafts", "send", "outbox", "mark_email_unread", "mark_email_read", "forward_to_inbox",
      "unsubscribe", "notifications", "notifications_active", "campaign", "rss_feed", "alternate_email",
      "contact_mail", "contact_phone", "quickreply", "newspaper", "feed", "article", "announcement",
      "breaking_news", "podcasts", "live_tv", "subscriptions", "mail_lock", "attach_file", "link",
      "forum", "chat", "chat_bubble", "sms", "call", "voicemail", "videocam", "share",
    ],
  },
  {
    label: "Work & Office",
    icons: [
      "work", "business", "business_center", "corporate_fare", "domain", "badge", "assignment",
      "assignment_turned_in", "task", "task_alt", "checklist", "description", "draft", "fact_check",
      "approval", "groups", "meeting_room", "co_present", "podium", "support_agent", "engineering",
      "construction", "build", "handyman", "print", "scanner", "fax", "desk", "draw", "edit_note",
      "sticky_note_2", "note_stack", "contract", "gavel", "policy", "balance", "signature", "handshake",
      "analytics", "bar_chart", "pie_chart", "leaderboard", "insights", "target", "rocket_launch",
    ],
  },
  {
    label: "Money & Finance",
    icons: [
      "account_balance", "finance_mode", "credit_card", "account_balance_wallet", "wallet", "savings",
      "receipt", "receipt_long", "payments", "paid", "attach_money", "euro", "currency_pound", "currency_yen",
      "currency_bitcoin", "price_check", "request_quote", "trending_up", "trending_down", "query_stats",
      "monitoring", "currency_exchange", "calculate", "percent", "real_estate_agent", "assured_workload",
      "toll", "point_of_sale", "atm", "monetization_on", "universal_currency_alt", "mintmark",
      "candlestick_chart", "show_chart", "price_change", "redeem", "card_membership",
    ],
  },
  {
    label: "Shopping & Delivery",
    icons: [
      "shopping_bag", "shopping_cart", "add_shopping_cart", "shopping_basket", "storefront", "store",
      "local_mall", "local_grocery_store", "local_convenience_store", "redeem", "card_giftcard",
      "featured_seasonal_and_gifts", "loyalty", "barcode_scanner", "qr_code_scanner", "local_shipping",
      "delivery_dining", "package_2", "orders", "inventory", "warehouse", "confirmation_number",
      "local_activity", "airplane_ticket", "theater_comedy", "checkroom", "apparel", "styler", "eyeglasses",
      "watch", "dry_cleaning", "local_laundry_service", "laundry",
    ],
  },
  {
    label: "Travel & Transit",
    icons: [
      "flight", "travel", "connecting_airports", "luggage", "backpack", "hotel", "bed", "king_bed", "villa",
      "cabin", "chalet", "cottage", "camping", "beach_access", "pool", "map", "explore", "near_me", "public",
      "globe", "language", "compass_calibration", "directions_car", "electric_car", "local_gas_station",
      "ev_station", "local_parking", "car_rental", "car_repair", "two_wheeler", "pedal_bike",
      "electric_scooter", "train", "subway", "tram", "directions_bus", "directions_boat", "sailing",
      "kayaking", "local_taxi", "commute", "airport_shuttle", "attractions", "museum", "fort", "castle",
      "synagogue", "church", "mosque", "temple_buddhist", "temple_hindu", "tour", "passport", "id_card",
    ],
  },
  {
    label: "Food & Drink",
    icons: [
      "restaurant", "restaurant_menu", "local_dining", "fastfood", "lunch_dining", "dinner_dining",
      "breakfast_dining", "brunch_dining", "ramen_dining", "local_pizza", "bakery_dining", "icecream",
      "cake", "cookie", "local_cafe", "coffee", "coffee_maker", "emoji_food_beverage", "local_bar",
      "wine_bar", "sports_bar", "liquor", "nightlife", "nutrition", "grocery", "egg", "kitchen",
      "cooking", "skillet", "blender", "oven", "takeout_dining", "set_meal", "tapas", "kebab_dining",
      "rice_bowl", "soup_kitchen", "bento",
    ],
  },
  {
    label: "Home & Living",
    icons: [
      "home", "house", "apartment", "holiday_village", "gite", "chair", "weekend", "table_restaurant",
      "bathtub", "shower", "light", "floor_lamp", "thermostat", "ac_unit", "heat_pump", "solar_power",
      "water_drop", "propane_tank", "recycling", "delete", "yard", "potted_plant", "grass", "fence",
      "garage", "door_front", "window", "roofing", "plumbing", "electrical_services", "cleaning_services",
      "pest_control", "carpenter", "hardware", "iron", "vacuum", "dishwasher", "microwave",
      "nest_cam_wired_stand", "home_work", "key", "lock",
    ],
  },
  {
    label: "Health & Wellness",
    icons: [
      "health_and_safety", "medical_services", "local_hospital", "emergency", "medication", "vaccines",
      "prescriptions", "stethoscope", "cardiology", "ecg_heart", "monitor_heart", "dentistry", "visibility",
      "psychology", "neurology", "healing", "bloodtype", "labs", "biotech", "microbiology", "spa",
      "self_improvement", "relax", "bedtime", "sleep", "fitness_center", "exercise", "directions_run",
      "directions_walk", "accessibility_new", "elderly", "pregnant_woman", "child_care",
      "baby_changing_station", "stroller",
    ],
  },
  {
    label: "People & Family",
    icons: [
      "group", "groups", "person", "people", "contacts", "account_circle", "supervisor_account",
      "diversity_1", "diversity_2", "diversity_3", "family_restroom", "family_home", "escalator_warning",
      "boy", "girl", "face", "sentiment_satisfied", "mood", "celebration", "party_mode",
      "volunteer_activism", "favorite", "heart_plus", "thumb_up", "reviews", "handshake", "waving_hand",
      "pets", "sound_detection_dog_barking", "cruelty_free", "raven", "flutter_dash",
    ],
  },
  {
    label: "Learning & Science",
    icons: [
      "school", "local_library", "library_books", "menu_book", "book", "auto_stories", "import_contacts",
      "history_edu", "edit", "draw", "architecture", "science", "experiment", "biotech", "psychology",
      "calculate", "functions", "translate", "abc", "spellcheck", "quiz", "assignment", "grading",
      "extension", "code", "terminal", "data_object", "database", "memory", "smart_toy", "robot_2",
      "rocket", "satellite_alt", "planet",
    ],
  },
  {
    label: "Entertainment & Arts",
    icons: [
      "music_note", "library_music", "album", "headphones", "headset_mic", "piano", "mic", "radio",
      "podcasts", "movie", "theaters", "tv", "live_tv", "smart_display", "play_circle", "videogame_asset",
      "sports_esports", "casino", "toys", "extension", "chess", "photo_camera", "camera_roll", "image",
      "palette", "brush", "color_lens", "format_paint", "theater_comedy", "festival", "stadium",
      "confirmation_number", "nightlife", "magic_button",
    ],
  },
  {
    label: "Sports & Outdoors",
    icons: [
      "sports_soccer", "sports_basketball", "sports_football", "sports_baseball", "sports_tennis",
      "sports_volleyball", "sports_golf", "sports_hockey", "sports_cricket", "sports_rugby",
      "sports_motorsports", "sports_martial_arts", "sports_gymnastics", "sports_handball", "sports_kabaddi",
      "sports_score", "scoreboard", "pool", "surfing", "scuba_diving", "kayaking", "rowing", "sailing",
      "downhill_skiing", "snowboarding", "ice_skating", "sledding", "skateboarding", "roller_skating",
      "hiking", "landscape", "terrain", "forest", "park", "camping", "cabin", "phishing", "pedal_bike",
      "directions_bike", "directions_run", "sprint",
    ],
  },
  {
    label: "Nature & Weather",
    icons: [
      "eco", "park", "forest", "nature", "nature_people", "potted_plant", "local_florist", "psychiatry",
      "compost", "grass", "water", "waves", "tsunami", "volcano", "landscape", "sunny", "clear_day",
      "partly_cloudy_day", "cloud", "rainy", "thunderstorm", "ac_unit", "weather_snowy", "foggy",
      "air", "tornado", "cyclone", "wb_twilight", "nights_stay", "dark_mode", "light_mode", "flare",
      "stars", "globe", "pets", "bug_report", "pest_control",
    ],
  },
  {
    label: "Tech & Security",
    icons: [
      "computer", "desktop_mac", "laptop_mac", "smartphone", "tablet_mac", "watch", "devices", "tv",
      "speaker", "headphones", "keyboard", "mouse", "router", "wifi", "bluetooth", "nfc", "usb",
      "cable", "power", "battery_full", "cloud", "cloud_sync", "cloud_upload", "cloud_download", "sync",
      "backup", "download", "upload", "storage", "hard_drive", "dns", "hub", "lan", "api", "webhook",
      "code", "terminal", "bug_report", "developer_board", "memory", "security", "shield", "verified_user",
      "key", "passkey", "lock", "vpn_key", "fingerprint", "admin_panel_settings", "settings", "tune",
    ],
  },
] as const;

export const CUSTOM_BUNDLE_ICONS: readonly string[] = [
  ...new Set(CUSTOM_BUNDLE_ICON_GROUPS.flatMap((group) => group.icons)),
];

export const ruleDescription = (type: RuleType): string => {
  if (type === "domain") return "Any sender at this domain.";
  if (type === "email") return "This exact sender.";
  if (type === "sender_name") return "Sender display name includes this text.";
  if (type === "recipient") return "Sent to or CC'd to this address.";
  return "Subject includes this text.";
};

export const rulePlaceholder = (type: RuleType): string => {
  if (type === "domain") return "example.com";
  if (type === "email") return "user@example.com";
  if (type === "sender_name") return "Newsletter Name";
  if (type === "recipient") return "you+tag@example.com";
  return "invoice";
};

export const rulePreview = (type: RuleType, value: string): string => {
  const normalized = normalizeRuleValue(type, value);
  if (!normalized) return ruleDescription(type);
  if (type === "domain") return `Sender domain is ${normalized}`;
  if (type === "email") return `Sender is ${normalized}`;
  if (type === "sender_name") return `Sender name contains "${normalized}"`;
  if (type === "recipient") return `Sent to ${normalized}`;
  return `Subject contains "${normalized}"`;
};

export const newCustomBundleRecord = (name: string, order: number): CustomBundleRecord => ({
  id: crypto.randomUUID(),
  name: name.trim(),
  color: DEFAULT_CUSTOM_BUNDLE_COLOR,
  icon: "label",
  order,
});

export const bundleKey = (selected: SelectedBundle): string => `${selected.kind}:${selected.id}`;

export const paneKey = (selected: SelectedPane): string =>
  selected.kind === "general" ||
  selected.kind === "accounts" ||
  selected.kind === "advanced" ||
  selected.kind === "privacy" ||
  selected.kind === "translation" ||
  selected.kind === "trips" ||
  selected.kind === "archive"
    ? selected.kind
    : bundleKey(selected);

/** Winner-first thread matches → per-rule badge; undefined when the rule doesn't match. */
export type RuleBadge = "wins" | "outranked";
export const threadBadge = (
  matches: readonly RouteRuleRecord[],
  ruleId: string,
): RuleBadge | undefined =>
  matches[0]?.id === ruleId
    ? "wins"
    : matches.some((r) => r.id === ruleId)
      ? "outranked"
      : undefined;
