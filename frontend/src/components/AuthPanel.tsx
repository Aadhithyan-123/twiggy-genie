import { useState, type FormEvent } from "react";
import { api, setToken } from "../lib/api";
import type { UserDiet, UserProfile } from "../types";

interface AuthPanelProps {
  onAuthenticated: (user: UserProfile) => void;
}

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS: UserDiet[] = ["veg", "jain", "eggetarian", "nonveg"];
const COMMON_ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

export function AuthPanel({ onAuthenticated }: AuthPanelProps) {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState<UserDiet>("jain");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState("500");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "signup"
          ? await api.signup({
              email,
              password,
              name: name || "Twiggy Diner",
              city,
              diet,
              allergens,
              budget: budget ? Number(budget) : null,
            })
          : await api.login(email, password);
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const handleQuickEvalSession = async () => {
    setError(null);
    setLoading(true);
    try {
      const { token } = await api.evalToken({
        diet,
        allergens,
        city,
        budget: Number(budget) || 500,
      });
      setToken(token);
      const { user } = await api.me();
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create isolated session");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl items-center px-5 py-12">
      <div className="grid w-full gap-10 md:grid-cols-12 md:items-start">
        <div className="md:col-span-5">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#D94E1F]">
            Editorial Food Commerce
          </p>
          <h1 className="font-editorial mt-3 text-5xl leading-[1.05] text-[#141413]">
            Twiggy Genie
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-[#57534E]">
            Deterministic dietary & allergen firewall, stateless MCP commerce,
            transactional order confirmations, and live SSE delivery tracking
            across six Indian cities.
          </p>

          <dl className="mt-8 space-y-3 border-t border-[#E8E6E1] pt-6 text-xs">
            <div className="flex justify-between">
              <dt className="text-[#57534E]">Restaurants indexed</dt>
              <dd className="font-num font-medium text-[#141413]">120</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#57534E]">Dishes verified</dt>
              <dd className="font-num font-medium text-[#141413]">3,000</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#57534E]">High-value reconfirm gate</dt>
              <dd className="font-num font-medium text-[#B45309]">&gt; ₹2,000</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-lg border border-[#E8E6E1] bg-white p-6 md:col-span-7">
          <div className="mb-5 flex items-center justify-between border-b border-[#E8E6E1] pb-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMode("signup")}
                className={`rounded px-3 py-1 text-sm font-medium ${
                  mode === "signup" ? "bg-[#141413] text-white" : "text-[#57534E]"
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => setMode("login")}
                className={`rounded px-3 py-1 text-sm font-medium ${
                  mode === "login" ? "bg-[#141413] text-white" : "text-[#57534E]"
                }`}
              >
                Sign In
              </button>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={handleQuickEvalSession}
              className="rounded border border-[#D94E1F]/35 bg-[#D94E1F]/8 px-3 py-1 text-xs font-medium text-[#D94E1F] hover:bg-[#D94E1F]/15"
            >
              Launch Isolated Eval User
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "signup" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#57534E]">Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Mehta"
                  className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#57534E]">Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#57534E]">Password</label>
                <input
                  required
                  type="password"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
                />
              </div>
            </div>

            {mode === "signup" && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#57534E]">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#57534E]">Diet</label>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as UserDiet)}
                      className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm"
                    >
                      {DIETS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#57534E]">
                      Budget (₹)
                    </label>
                    <input
                      type="number"
                      min={100}
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      className="font-num w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#57534E]">
                    Allergens to strictly block
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_ALLERGENS.map((allergen) => {
                      const active = allergens.includes(allergen);
                      return (
                        <button
                          key={allergen}
                          type="button"
                          onClick={() => toggleAllergen(allergen)}
                          className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? "border-[#B91C1C] bg-[#B91C1C]/10 text-[#B91C1C]"
                              : "border-[#E8E6E1] bg-white text-[#57534E]"
                          }`}
                        >
                          {allergen.replace("_", " ")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {error && (
              <p className="rounded border border-[#B91C1C]/30 bg-[#B91C1C]/8 px-3 py-2 text-xs text-[#B91C1C]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded bg-[#D94E1F] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#C2441A] disabled:opacity-60"
            >
              {loading
                ? "Authenticating..."
                : mode === "signup"
                  ? "Create Profile & Continue"
                  : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
