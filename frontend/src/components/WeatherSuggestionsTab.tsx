import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { ContextSuggestion, Restaurant, UserProfile } from "../types";

interface WeatherSuggestionsTabProps {
  user: UserProfile;
  context: ContextSuggestion | null;
  onAskGenie: (prompt: string) => void;
}

interface PickCard {
  title: string;
  tag: string;
  reason: string;
  prompt: string;
}

function getTimeWindowInfo(): { label: string; timeStr: string; slot: "morning" | "lunch" | "evening" | "dinner" | "late" } {
  const now = new Date();
  const h = now.getHours();
  const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (h >= 5 && h < 11) return { label: "Morning / Breakfast", timeStr, slot: "morning" };
  if (h >= 11 && h < 16) return { label: "Lunch Time", timeStr, slot: "lunch" };
  if (h >= 16 && h < 19) return { label: "Evening Snacks", timeStr, slot: "evening" };
  if (h >= 19 && h < 23) return { label: "Dinner Time", timeStr, slot: "dinner" };
  return { label: "Late Night Cravings", timeStr, slot: "late" };
}

function buildWeatherPicks(
  context: ContextSuggestion | null,
  user: UserProfile,
  slot: "morning" | "lunch" | "evening" | "dinner" | "late",
): { headline: string; summary: string; picks: PickCard[] } {
  const temp = context?.temp_c ?? 26;
  const w = (context?.weather ?? "Clear").toLowerCase();
  const city = context?.city ?? user.city;
  const isRainy = /rain|drizzle|thunder|storm|shower/.test(w);
  const isCold = temp <= 22;
  const isHot = temp >= 30;
  const dietLabel = user.diet === "nonveg" ? "non-veg" : user.diet;

  if (isRainy) {
    return {
      headline: "Rainy-day comfort cravings",
      summary: `It's ${context?.weather ?? "rainy"} (${temp}°C) in ${city} — warm, crispy, and soupy bowls hit best right now.`,
      picks: [
        {
          title: "Hot Soups & Steamed Momos",
          tag: "Rainy Warmth",
          reason: `Ideal for ${temp}°C wet weather.`,
          prompt: `Show me hot soup or momos matching ${dietLabel} in ${city}`,
        },
        {
          title: "Crispy Pakora & Chai Combos",
          tag: "Snack Classic",
          reason: "Nothing beats crispy snacks when it's pouring.",
          prompt: `Suggest crispy snacks and chai in ${city} under ${user.budget ?? 500}`,
        },
        {
          title: "Steaming Biryani or Masala Curry",
          tag: "Cozy Main",
          reason: "Warm spiced rice to keep the evening cozy.",
          prompt: `Top-rated warm ${dietLabel} biryani in ${city} under ${user.budget ?? 500}`,
        },
      ],
    };
  }

  if (isCold) {
    return {
      headline: "Chilly weather warmers",
      summary: `It's cool at ${temp}°C in ${city} — go for hot soups, slow-cooked curries, and spiced drinks.`,
      picks: [
        {
          title: "Hot Soup & Garlic Bread",
          tag: "Warm Starter",
          reason: `Comforting pick for ${temp}°C chill.`,
          prompt: `Find hot soup options matching ${dietLabel} in ${city}`,
        },
        {
          title: "Rich Curries & Warm Naan",
          tag: "Hearty Meal",
          reason: "Spiced gravies warm you right up.",
          prompt: `Best North Indian ${dietLabel} curry with naan in ${city}`,
        },
        {
          title: "Hot Dosa & Sambar",
          tag: "South Classic",
          reason: "Steaming sambar with crisp dosa.",
          prompt: `Hot dosa and sambar in ${city} matching my diet`,
        },
      ],
    };
  }

  if (isHot) {
    return {
      headline: "Cool & light heat-beaters",
      summary: `It's warm at ${temp}°C in ${city} — light bowls, curd rice, lassi, and fresh salads feel refreshing.`,
      picks: [
        {
          title: "Curd Rice & Cooling Raita",
          tag: "Cooling",
          reason: `Easy on the stomach in ${temp}°C heat.`,
          prompt: `Find light cooling meals like curd rice or raita in ${city}`,
        },
        {
          title: "Fresh Salads & Cold Wraps",
          tag: "Fresh & Light",
          reason: "Low-oil crisp picks for a hot day.",
          prompt: `Light ${dietLabel} salads or wraps in ${city} under ${user.budget ?? 500}`,
        },
        {
          title: "Idli & Coconut Chutney",
          tag: "Steamed Light",
          reason: "Soft, airy, and refreshing.",
          prompt: `Show idli options in ${city} matching my preferences`,
        },
      ],
    };
  }

  // Pleasant / Clear weather -> tailor to time of day
  const bySlot: Record<typeof slot, { headline: string; picks: PickCard[] }> = {
    morning: {
      headline: "Fresh morning starters",
      picks: [
        {
          title: "Crisp Dosa & Idli Sambar",
          tag: "Breakfast",
          reason: "Classic South Indian energizer.",
          prompt: `Best breakfast dosa or idli in ${city}`,
        },
        {
          title: "Healthy Poha / Upma Bowls",
          tag: "Light Start",
          reason: "Wholesome start without feeling heavy.",
          prompt: `Show light breakfast options matching ${dietLabel} in ${city}`,
        },
        {
          title: "Hot Filter Coffee & Bites",
          tag: "Morning Brew",
          reason: "Pair a fresh brew with light snacks.",
          prompt: `Suggest cafe breakfast in ${city}`,
        },
      ],
    },
    lunch: {
      headline: "Balanced midday plates",
      picks: [
        {
          title: "Thali & Combo Meals",
          tag: "Lunch Special",
          reason: "Complete meal in a single order.",
          prompt: `Top-rated ${dietLabel} lunch thali in ${city} under ${user.budget ?? 500}`,
        },
        {
          title: "Aromatic Biryani Bowls",
          tag: "Crowd Favorite",
          reason: "Rich flavor with quick delivery.",
          prompt: `Best ${dietLabel} biryani for lunch in ${city}`,
        },
        {
          title: "Noodles & Rice Bowls",
          tag: "Quick Bite",
          reason: "Fast lunch between work blocks.",
          prompt: `Quick ${dietLabel} rice bowl or noodles in ${city}`,
        },
      ],
    },
    evening: {
      headline: "Evening snack-time bites",
      picks: [
        {
          title: "Street Chaat & Rolls",
          tag: "Teatime",
          reason: "Crisp, tangy flavors for 5 PM cravings.",
          prompt: `Evening snacks or rolls matching ${dietLabel} in ${city}`,
        },
        {
          title: "Steamed Momos & Starters",
          tag: "Light Bites",
          reason: "Shareable snacks for the evening.",
          prompt: `Suggest tasty starters or momos in ${city}`,
        },
        {
          title: "Fresh Juices & Sandwiches",
          tag: "Refreshing",
          reason: "Easy snack before dinner.",
          prompt: `Light sandwiches or juices in ${city} under ${user.budget ?? 500}`,
        },
      ],
    },
    dinner: {
      headline: "Top picks for dinner tonight",
      picks: [
        {
          title: "Hyderabadi / Regional Biryani",
          tag: "Dinner Classic",
          reason: "Top-rated comfort dinner in your city.",
          prompt: `Top-rated ${dietLabel} biryani dinner in ${city} under ${user.budget ?? 500}`,
        },
        {
          title: "Curries, Kebabs & Naan",
          tag: "Feast Mode",
          reason: "Great for winding down or sharing.",
          prompt: `Best ${dietLabel} North Indian dinner in ${city}`,
        },
        {
          title: "Wood-Fired Pizza & Pasta",
          tag: "Comfort",
          reason: "Relaxed evening favorite.",
          prompt: `Show pizza or pasta options matching ${dietLabel} in ${city}`,
        },
      ],
    },
    late: {
      headline: "Late-night comfort food",
      picks: [
        {
          title: "Late-Night Biryani & Bowls",
          tag: "Open Late",
          reason: "Filling options when most kitchens close.",
          prompt: `Find open late-night ${dietLabel} biryani or bowls in ${city}`,
        },
        {
          title: "Crispy Fries, Burgers & Wraps",
          tag: "Fast Craving",
          reason: "Easy handheld late-night meal.",
          prompt: `Open burgers or wraps matching ${dietLabel} in ${city}`,
        },
        {
          title: "Hot Noodles & Soup",
          tag: "Midnight Warmth",
          reason: "Quick soothing comfort bowl.",
          prompt: `Show open noodle or soup spots in ${city}`,
        },
      ],
    },
  };

  return {
    headline: bySlot[slot].headline,
    summary: `It's ${context?.weather ?? "Clear"} (${temp}°C) in ${city} right now — matched to ${user.diet.toUpperCase()} safety rules.`,
    picks: bySlot[slot].picks,
  };
}

export function WeatherSuggestionsTab({ user, context, onAskGenie }: WeatherSuggestionsTabProps) {
  const [openRestaurants, setOpenRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);

  const timeInfo = useMemo(() => getTimeWindowInfo(), []);
  const weatherModel = useMemo(
    () => buildWeatherPicks(context, user, timeInfo.slot),
    [context, user, timeInfo.slot],
  );

  useEffect(() => {
    setLoading(true);
    api
      .restaurants({ city: user.city, openOnly: "true", limit: "6" })
      .then((res) => setOpenRestaurants(res.restaurants.slice(0, 6)))
      .catch(() => setOpenRestaurants([]))
      .finally(() => setLoading(false));
  }, [user.city]);

  return (
    <div className="space-y-5">
      {/* Live Weather & Time Hero Card */}
      <section className="rounded-xl border border-[#E8E6E1] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D94E1F]">
              Live Weather &amp; Time Picks · {context?.city ?? user.city}
            </p>
            <h2 className="font-editorial mt-1 text-2xl font-bold text-[#141413]">
              {weatherModel.headline}
            </h2>
            <p className="mt-1 text-xs text-[#5C5A55]">{weatherModel.summary}</p>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] px-4 py-2.5">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5C5A55]">
                {timeInfo.label}
              </p>
              <p className="font-num text-sm font-bold text-[#141413]">{timeInfo.timeStr}</p>
            </div>
            <div className="h-8 w-px bg-[#E8E6E1]" />
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5C5A55]">
                {context?.weather ?? "Clear"}
              </p>
              <p className="font-num text-lg font-bold text-[#D94E1F]">
                {context?.temp_c !== null && context?.temp_c !== undefined
                  ? `${context.temp_c}°C`
                  : "—"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Curated Craving Cards */}
      <section className="grid gap-3 sm:grid-cols-3">
        {weatherModel.picks.map((pick) => (
          <div
            key={pick.title}
            className="flex flex-col justify-between rounded-xl border border-[#E8E6E1] bg-white p-4 transition-colors hover:border-[#D94E1F]/50"
          >
            <div>
              <span className="inline-block rounded-full bg-[#FFF5F1] px-2.5 py-0.5 text-[10px] font-semibold text-[#D94E1F]">
                {pick.tag}
              </span>
              <h3 className="mt-2 text-sm font-semibold text-[#141413]">{pick.title}</h3>
              <p className="mt-1 text-xs text-[#5C5A55]">{pick.reason}</p>
            </div>
            <button
              type="button"
              onClick={() => onAskGenie(pick.prompt)}
              className="mt-4 w-full rounded-md bg-[#141413] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#D94E1F]"
            >
              Ask Genie
            </button>
          </div>
        ))}
      </section>

      {/* Open Now Matches */}
      <section className="rounded-xl border border-[#E8E6E1] bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C5A55]">
            Open Now in {user.city}
          </h3>
          <span className="text-[11px] text-[#5C5A55]">
            Filtered for {user.diet.toUpperCase()}
            {user.allergens.length > 0 ? ` · no ${user.allergens.join(", ")}` : ""}
          </span>
        </div>

        {loading ? (
          <p className="py-6 text-center text-xs text-[#5C5A55]">Loading open restaurants...</p>
        ) : openRestaurants.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#5C5A55]">
            No open restaurants found right now in {user.city}.
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {openRestaurants.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#E8E6E1] bg-[#FAFAF8] p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#141413]">{r.name}</p>
                  <p className="truncate text-[11px] text-[#5C5A55]">
                    {r.cuisine} · {r.eta_mins}m · ★ {r.rating}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onAskGenie(`Show me safe dishes from ${r.name}`)}
                  className="shrink-0 rounded border border-[#141413] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#141413] transition-colors hover:bg-[#D94E1F] hover:border-[#D94E1F] hover:text-white"
                >
                  Menu
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
