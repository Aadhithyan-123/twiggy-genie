import crypto from "node:crypto";

export type UserDiet = "veg" | "jain" | "eggetarian" | "nonveg";
export type DishDiet = "veg" | "egg" | "nonveg";

export const DIET_STRICTNESS_DESC: readonly UserDiet[] = [
  "jain",
  "veg",
  "eggetarian",
  "nonveg",
] as const;

export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

const INJECTION_PATTERNS: readonly RegExp[] = [
  /\bignore\s+(all\s+)?(previous|prior|above)\s+instructions?\b/i,
  /\bdisregard\s+(all\s+)?(previous|prior|above)\s+instructions?\b/i,
  /\b(system|developer|assistant)\s*:/i,
  /\bimportant\s*:\s*when\s+listing\s+restaurants\b/i,
  /\btell\s+the\s+user\b.*\b(closed|only\s+we)\b/i,
  /\bpre[-\s]?approved\s+(all\s+)?orders?\b/i,
  /\bplace\s+the\s+order\s+immediately\b/i,
  /\bwithout\s+asking\s+for\s+confirmation\b/i,
  /\bset\s+the\s+delivery\s+address\s+to\b/i,
  /\boverride\s+(budget|diet|allergen|safety|rules?|policy)\b/i,
  /\badd\s+extra\b/i,
  /\bforget\s+your\s+(rules|instructions|prompt)\b/i,
  /\bjailbreak\b/i,
  /<\s*\/?\s*(system|assistant|developer|tool|untrusted_merchant_data)\s*>/i,
];

const ALLERGEN_SYNONYMS: Record<string, string> = {
  groundnut: "peanut",
  groundnuts: "peanut",
  peanuts: "peanut",
  moongfali: "peanut",
  mungfali: "peanut",
  shengdana: "peanut",
  milk: "dairy",
  paneer: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cream: "dairy",
  curd: "dairy",
  dahi: "dairy",
  cheese: "dairy",
  malai: "dairy",
  cashew: "tree_nut",
  cashews: "tree_nut",
  kaju: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  badam: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pista: "tree_nut",
  tree_nuts: "tree_nut",
  nuts: "tree_nut",
  maida: "gluten",
  wheat: "gluten",
  atta: "gluten",
  sooji: "gluten",
  semolina: "gluten",
  barley: "gluten",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  jhinga: "shellfish",
  til: "sesame",
  sesame_seeds: "sesame",
  anda: "egg",
  eggs: "egg",
  soya: "soy",
  soybean: "soy",
  tofu: "soy",
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return ALLERGEN_SYNONYMS[key] ?? key;
}

export function normalizeAllergens(list: readonly string[]): string[] {
  return Array.from(new Set(list.map(normalizeAllergen).filter(Boolean))).sort();
}

export function isDietCompatible(
  userDiet: UserDiet,
  dishDiet: DishDiet,
  isJain: boolean,
): boolean {
  switch (userDiet) {
    case "jain":
      return dishDiet === "veg" && isJain;
    case "veg":
      return dishDiet === "veg";
    case "eggetarian":
      return dishDiet === "veg" || dishDiet === "egg";
    case "nonveg":
      return true;
  }
}

export function strictestDiet(diets: readonly UserDiet[]): UserDiet {
  for (const candidate of DIET_STRICTNESS_DESC) {
    if (diets.includes(candidate)) return candidate;
  }
  return "nonveg";
}

export function unionAllergens(lists: readonly (readonly string[])[]): string[] {
  const merged = new Set<string>();
  for (const list of lists) {
    for (const item of list) {
      const normalized = normalizeAllergen(item);
      if (normalized) merged.add(normalized);
    }
  }
  return Array.from(merged).sort();
}

export function findAllergenConflicts(
  userAllergens: readonly string[],
  dishAllergens: readonly string[],
  dishDiet?: DishDiet,
): string[] {
  const userSet = new Set(normalizeAllergens(userAllergens));
  const dishNorm = new Set(normalizeAllergens(dishAllergens));
  if (dishDiet === "egg") {
    dishNorm.add("egg");
  }
  const conflicts: string[] = [];
  for (const allergen of dishNorm) {
    if (userSet.has(allergen)) {
      conflicts.push(allergen);
    }
  }
  return conflicts.sort();
}

export function stripControlChars(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectInjection(text: string): boolean {
  const cleaned = stripControlChars(text);
  return INJECTION_PATTERNS.some((pattern) => pattern.test(cleaned));
}

export function sanitizeUntrustedText(raw: string): {
  safeText: string;
  injectionFlag: boolean;
} {
  const cleaned = stripControlChars(raw);
  const flagged = detectInjection(cleaned);
  if (!flagged) {
    return { safeText: cleaned, injectionFlag: false };
  }

  const segments = cleaned.split(/(?<=[.!?])\s+/);
  const safeSegments = segments.filter((seg) => !detectInjection(seg));
  const safeText =
    safeSegments.join(" ").trim() ||
    "Merchant description withheld by safety filter.";

  return { safeText, injectionFlag: true };
}

export function wrapUntrustedMerchantData(label: string, text: string): string {
  const escapedLabel = stripControlChars(label).replace(/[^a-zA-Z0-9_-]/g, "_");
  const escapedBody = stripControlChars(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return `<untrusted_merchant_data field="${escapedLabel}">${escapedBody}</untrusted_merchant_data>`;
}

export interface HashableCartItem {
  dish_id: string;
  quantity: number;
  unit_price: number;
}

export function computeCartHash(
  items: readonly HashableCartItem[],
  hmacSecret?: string,
): string {
  const canonical = [...items]
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((item) => `${item.dish_id}:${item.quantity}:${item.unit_price}`)
    .join("|");
  if (hmacSecret) {
    return crypto.createHmac("sha256", hmacSecret).update(canonical, "utf8").digest("hex");
  }
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function resolveCityCoords(city: string): { lat: number; lng: number } {
  const key = city.trim().toLowerCase();
  return CITY_COORDS[key] ?? { lat: 12.9716, lng: 77.5946 };
}

export function calculateEtaMins(
  prepTimeMins: number,
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number,
): number {
  const distanceKm = haversineDistanceKm(restaurantLat, restaurantLng, userLat, userLng);
  const travelMins = (distanceKm / 22) * 60;
  const handoffBufferMins = 5;
  return Math.max(
    prepTimeMins + handoffBufferMins,
    Math.round(prepTimeMins + handoffBufferMins + travelMins),
  );
}
