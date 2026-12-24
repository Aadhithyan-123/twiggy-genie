import type { ContextSuggestion, UserProfile } from "../types";

interface HeaderProps {
  user: UserProfile;
  cartCount: number;
  activeTab: "discover" | "genie" | "orders" | "group";
  context: ContextSuggestion | null;
  onTabChange: (tab: "discover" | "genie" | "orders" | "group") => void;
  onSignOut: () => void;
}

export function Header({
  user,
  cartCount,
  activeTab,
  context,
  onTabChange,
  onSignOut,
}: HeaderProps) {
  const tabs: Array<{ id: HeaderProps["activeTab"]; label: string }> = [
    { id: "discover", label: "Restaurants" },
    { id: "genie", label: "Genie Agent" },
    { id: "orders", label: "Orders" },
    { id: "group", label: "Group" },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[#E8E6E1] bg-[#FAFAF8]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => onTabChange("discover")}
            className="flex items-baseline gap-2 text-left"
          >
            <span className="font-editorial text-2xl tracking-tight text-[#141413]">
              Twiggy Genie
            </span>
            <span className="text-[11px] font-medium uppercase tracking-widest text-[#D94E1F]">
              {user.city}
            </span>
          </button>

          <nav className="hidden items-center gap-1 sm:flex">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#141413] text-[#FAFAF8]"
                      : "text-[#57534E] hover:bg-[#EFECE6] hover:text-[#141413]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {context && (
            <span className="hidden rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-xs text-[#57534E] md:inline-block">
              {context.meal_window} · {context.weather}
              {context.temp_c !== null ? (
                <span className="font-num ml-1">{context.temp_c}°C</span>
              ) : null}
            </span>
          )}

          <span className="rounded border border-[#1E6F50]/25 bg-[#1E6F50]/8 px-2.5 py-1 text-xs font-medium text-[#1E6F50]">
            {user.diet.toUpperCase()}
            {user.allergens.length > 0 ? ` · no ${user.allergens.join(", ")}` : ""}
          </span>

          <span className="font-num rounded border border-[#E8E6E1] bg-white px-2.5 py-1 text-xs font-medium text-[#141413]">
            Cart {cartCount}
          </span>

          <button
            type="button"
            onClick={onSignOut}
            className="text-xs font-medium text-[#57534E] hover:text-[#B91C1C]"
          >
            Sign out
          </button>
        </div>
      </div>

      <div className="flex gap-1 border-t border-[#E8E6E1] px-4 py-2 sm:hidden">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange(tab.id)}
            className={`flex-1 rounded px-2 py-1 text-xs font-medium ${
              activeTab === tab.id ? "bg-[#141413] text-white" : "text-[#57534E]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </header>
  );
}
