import type { ContextSuggestion, UserProfile } from "../types";

export type AppTab = "discover" | "genie" | "weather" | "orders" | "group" | "cart";

interface HeaderProps {
  user: UserProfile;
  cartCount: number;
  activeTab: AppTab;
  context: ContextSuggestion | null;
  onTabChange: (tab: AppTab) => void;
  onOpenProfile: () => void;
  onCartClick: () => void;
  onSignOut: () => void;
}

const DIET_LABELS: Record<UserProfile["diet"], string> = {
  veg: "Veg",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-Veg",
};

export function Header({
  user,
  cartCount,
  activeTab,
  context,
  onTabChange,
  onOpenProfile,
  onCartClick,
  onSignOut,
}: HeaderProps) {
  const tabs: Array<{ id: AppTab; label: string; badge?: number }> = [
    { id: "discover", label: "Restaurants" },
    { id: "genie", label: "Genie" },
    { id: "weather", label: "Weather & Picks" },
    { id: "orders", label: "Orders" },
    { id: "group", label: "Group" },
    { id: "cart", label: "Cart", badge: cartCount },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[#E8E6E1] bg-[#FAFAF8]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-4 lg:gap-6">
          <button
            type="button"
            onClick={() => onTabChange("discover")}
            className="shrink-0 text-left transition-opacity hover:opacity-80"
          >
            <div className="flex items-baseline gap-2">
              <span className="font-editorial text-lg font-bold leading-tight text-[#141413] sm:text-xl">
                Twiggy Genie
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] font-medium text-[#5C5A55]">
              <span className="text-[#141413]">{user.name}</span>
              <span className="mx-1">·</span>
              <span className="text-[#D94E1F]">{user.city}</span>
              <span className="mx-1">·</span>
              <span className="text-[#1E6F50]">{DIET_LABELS[user.diet] ?? user.diet}</span>
            </p>
          </button>

          <nav className="hidden items-center gap-1 md:flex">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#141413] text-[#FAFAF8]"
                      : "text-[#5C5A55] hover:bg-[#F3F2EE] hover:text-[#141413]"
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.badge === "number" && tab.badge > 0 && (
                    <span
                      className={`font-num inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                        active ? "bg-[#D94E1F] text-white" : "bg-[#D94E1F] text-white"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {context && (
            <button
              type="button"
              onClick={() => onTabChange("weather")}
              className="hidden rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-xs text-[#5C5A55] transition-colors hover:border-[#D94E1F]/40 hover:text-[#141413] xl:inline-block"
            >
              {context.meal_window} · {context.weather}
              {context.temp_c !== null ? (
                <span className="font-num ml-1">{context.temp_c}°C</span>
              ) : null}
            </button>
          )}

          {/* Prominent Profile Button */}
          <button
            type="button"
            onClick={onOpenProfile}
            className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#1E6F50] bg-[#1E6F50] px-3 py-1 text-xs font-bold text-white shadow-sm transition-all hover:bg-[#17573E] hover:shadow active:scale-[0.98]"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>Profile</span>
            {user.allergens.length > 0 && (
              <span className="hidden rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold sm:inline">
                no {user.allergens.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onCartClick}
            aria-label={`Open cart with ${cartCount} items`}
            className={`hidden items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-all active:scale-[0.98] sm:inline-flex md:hidden ${
              cartCount > 0
                ? "border-[#D94E1F]/40 bg-[#FFF5F1] text-[#141413]"
                : "border-[#E8E6E1] bg-white text-[#141413]"
            }`}
          >
            <span>Cart</span>
            <span
              className={`font-num inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                cartCount > 0 ? "bg-[#D94E1F] text-white" : "bg-[#E8E6E1] text-[#5C5A55]"
              }`}
            >
              {cartCount}
            </span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="rounded px-2 py-1 text-xs font-medium text-[#5C5A55] transition-colors hover:bg-[#FCEEEE] hover:text-[#B91C1C]"
          >
            Sign out
          </button>
        </div>
      </div>

      {/* Mobile scrollable tab bar */}
      <div className="flex gap-1 overflow-x-auto border-t border-[#E8E6E1] px-3 py-2 md:hidden">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
                active ? "bg-[#141413] text-white" : "text-[#5C5A55] hover:bg-[#F3F2EE]"
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.badge === "number" && tab.badge > 0 && (
                <span className="font-num inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#D94E1F] px-1 text-[10px] font-bold text-white">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </header>
  );
}
