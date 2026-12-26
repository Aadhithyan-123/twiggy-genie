import { useState, type FormEvent } from "react";
import { api, setToken } from "../lib/api";
import type { UserDiet, UserProfile } from "../types";

interface AuthPanelProps {
  onAuthenticated: (user: UserProfile) => void;
}

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const DIETS: UserDiet[] = ["veg", "jain", "eggetarian", "nonveg"];
const COMMON_ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  ) : (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function AuthPanel({ onAuthenticated }: AuthPanelProps) {
  const [mode, setMode] = useState<"signup" | "login" | "forgot">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetStep, setResetStep] = useState<"request" | "confirm">("request");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState<UserDiet>("jain");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState("500");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const switchMode = (next: "signup" | "login" | "forgot") => {
    setMode(next);
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setResetToken("");
    setResetStep("request");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setError(null);
    setSuccess(null);
  };

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (mode === "signup") {
      if (password.length < 8) {
        setError("Password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match. Please re-enter both fields.");
        return;
      }
    }

    if (mode === "forgot" && resetStep === "confirm") {
      if (!resetToken.trim()) {
        setError("Please enter the 10-minute reset token.");
        return;
      }
      if (password.length < 6) {
        setError("New password must be at least 6 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match. Please re-enter both fields.");
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === "forgot") {
        if (resetStep === "request") {
          const res = await api.requestPasswordReset(email.trim());
          setResetToken(res.token ?? "");
          setResetStep("confirm");
          setPassword("");
          setConfirmPassword("");
          setSuccess(res.message);
          return;
        }
        const res = await api.resetPasswordWithToken(resetToken.trim(), password);
        setSuccess(res.message || "Password reset successfully. Please sign in.");
        setMode("login");
        setResetToken("");
        setResetStep("request");
        setPassword("");
        setConfirmPassword("");
        setShowPassword(false);
        setShowConfirmPassword(false);
        return;
      }

      const res =
        mode === "signup"
          ? await api.signup({
              email: email.trim(),
              password,
              name: name.trim() || "Twiggy Diner",
              city,
              diet,
              allergens,
              budget: budget ? Number(budget) : null,
            })
          : await api.login(email.trim(), password);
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
    setSuccess(null);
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
            Deterministic dietary &amp; allergen firewall, stateless MCP commerce,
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
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E6E1] pb-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => switchMode("signup")}
                className={`rounded px-3 py-1 text-sm font-medium ${
                  mode === "signup" ? "bg-[#141413] text-white" : "text-[#57534E]"
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={`rounded px-3 py-1 text-sm font-medium ${
                  mode === "login" || mode === "forgot" ? "bg-[#141413] text-white" : "text-[#57534E]"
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

          <form key={mode} onSubmit={handleSubmit} autoComplete="on" className="space-y-4">
            {mode === "forgot" && (
              <div className="rounded border border-[#B45309]/35 bg-[#FEF6EA] px-3 py-2 text-xs text-[#92400E]">
                Enter your account email to receive a 10-minute single-use reset token.
                {" "}
                <span className="opacity-90">
                  (Demo mode displays the token here directly; production sends it by email.)
                </span>
              </div>
            )}

            {mode === "signup" && (
              <div>
                <label htmlFor="signup-name" className="mb-1 block text-xs font-medium text-[#57534E]">
                  Name
                </label>
                <input
                  id="signup-name"
                  name="name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
                />
              </div>
            )}

            {(mode !== "forgot" || resetStep === "request") && (
              <div>
                <label htmlFor={`${mode}-email`} className="mb-1 block text-xs font-medium text-[#57534E]">
                  Email
                </label>
                <input
                  id={`${mode}-email`}
                  name="email"
                  required
                  type="email"
                  autoComplete={mode === "login" ? "email" : "off"}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
                />
              </div>
            )}

            {mode === "forgot" && resetStep === "confirm" && (
              <div>
                <label htmlFor="reset-token-input" className="mb-1 block text-xs font-medium text-[#57534E]">
                  Reset Token (10-min TTL)
                </label>
                <input
                  id="reset-token-input"
                  name="resetToken"
                  required
                  type="text"
                  autoComplete="off"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste your 10-minute reset token"
                  className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 font-mono text-sm focus:border-[#141413] focus:outline-none"
                />
              </div>
            )}

            {(mode !== "forgot" || resetStep === "confirm") && (
              <div className={mode === "login" ? "space-y-1.5" : "grid gap-3 sm:grid-cols-2"}>
                <div>
                  <label htmlFor={`${mode}-password`} className="mb-1 block text-xs font-medium text-[#57534E]">
                    {mode === "forgot" ? "New Password" : "Password"}
                  </label>
                  <div className="relative">
                    <input
                      id={`${mode}-password`}
                      name="password"
                      required
                      type={showPassword ? "text" : "password"}
                      minLength={mode === "forgot" ? 6 : 8}
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        mode === "login"
                          ? "Enter password"
                          : mode === "forgot"
                            ? "At least 6 characters"
                            : "Min 8 characters"
                      }
                      className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 pr-10 text-sm focus:border-[#141413] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#57534E] hover:text-[#141413]"
                    >
                      <EyeIcon visible={showPassword} />
                    </button>
                  </div>
                </div>

                {(mode === "signup" || mode === "forgot") && (
                  <div>
                    <label htmlFor={`${mode}-confirm-password`} className="mb-1 block text-xs font-medium text-[#57534E]">
                      {mode === "forgot" ? "Confirm New Password" : "Confirm Password"}
                    </label>
                    <div className="relative">
                      <input
                        id={`${mode}-confirm-password`}
                        name="confirmPassword"
                        required
                        type={showConfirmPassword ? "text" : "password"}
                        minLength={mode === "forgot" ? 6 : 8}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder={mode === "forgot" ? "Re-enter new password" : "Re-enter password"}
                        className="w-full rounded border border-[#E8E6E1] bg-[#FAFAF8] px-3 py-2 pr-10 text-sm focus:border-[#141413] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#57534E] hover:text-[#141413]"
                      >
                        <EyeIcon visible={showConfirmPassword} />
                      </button>
                    </div>
                  </div>
                )}

                {mode === "login" && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="text-xs font-medium text-[#D94E1F] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}
              </div>
            )}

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

            {success && (
              <p className="rounded border border-[#1E6F50]/30 bg-[#EDF6F2] px-3 py-2 text-xs text-[#1E6F50]">
                {success}
              </p>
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
                ? mode === "forgot"
                  ? "Resetting Password..."
                  : "Authenticating..."
                : mode === "signup"
                  ? "Create Profile & Continue"
                  : mode === "forgot"
                    ? resetStep === "request"
                      ? "Send Reset Token"
                      : "Reset Password"
                    : "Sign In"}
            </button>

            {mode === "forgot" && (
              <button
                type="button"
                onClick={() => switchMode("login")}
                className="w-full rounded border border-[#E8E6E1] bg-white px-4 py-2 text-xs font-medium text-[#57534E] hover:text-[#141413]"
              >
                ← Back to Sign In
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
