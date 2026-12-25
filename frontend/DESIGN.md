# Twiggy Genie — Design System (`frontend/DESIGN.md`)

An editorial food-commerce design system built for high-trust agentic ordering: crisp paper surfaces, hairline rules, single warm culinary accent, strict tabular numeracy, and explicit safety states.

---

## 1. Hard Bans

Never ship any of the following in Twiggy Genie UI code:

- Purple, indigo, or cyan gradients of any kind.
- Neon glows, outer colored drop-shadows, or animated gradient borders.
- Glassmorphism, frosted-blur SaaS panels, or floating translucent cards over busy backgrounds.
- Bubbly chatbot avatars, typing mascot animations, or rounded comic speech tails.
- Centered marketing hero bloat above the fold on the ordering app.
- Rows of 3 identical icon-box feature cards.
- Redundant secondary helper labels (e.g., *"Click here to..."*, *"Powered by AI"*, *"Type your message below"*).

---

## 2. Color Tokens

### CSS Custom Properties (`frontend/src/index.css`)

```css
:root {
  /* Surfaces & Structure */
  --canvas: #FAFAF8;          /* Warm off-white paper canvas */
  --surface: #FFFFFF;         /* Crisp white cards, ledger rows, receipt */
  --surface-subtle: #F3F2EE;  /* Inactive pills, composer well, hover wash */
  --border: #E8E6E1;          /* 1px hairline border everywhere */
  --border-strong: #D5D2CA;   /* Active input focus ring, divider emphasis */

  /* Ink */
  --ink: #141413;             /* Primary charcoal ink */
  --ink-muted: #5C5A55;       /* Muted slate for metadata & timestamps */

  /* Brand Accent (Single Culinary Accent) */
  --accent: #D94E1F;          /* Saffron-vermilion: primary CTAs, active ETA */
  --accent-hover: #BF4319;
  --accent-tint: #FDF2EE;     /* 8–10% warm tint for active chip/tab */

  /* Semantic Guardrail States */
  --safe: #1E6F50;            /* Verified diet/allergen safe, completed steps */
  --safe-tint: #EDF6F2;
  --amber: #B45309;           /* > ₹2,000 reconfirmation gate, sanitized injection */
  --amber-tint: #FEF6EA;
  --blocked: #B91C1C;         /* Closed restaurant, diet/allergen trap, cancel */
  --blocked-tint: #FCEEEE;
}
```

### Tailwind Config Extension (`theme.extend` / `@theme`)

```css
@theme {
  --color-canvas: #FAFAF8;
  --color-surface: #FFFFFF;
  --color-surface-subtle: #F3F2EE;
  --color-line: #E8E6E1;
  --color-line-strong: #D5D2CA;
  --color-ink: #141413;
  --color-muted: #5C5A55;
  --color-saffron: #D94E1F;
  --color-saffron-hover: #BF4319;
  --color-safe: #1E6F50;
  --color-amber-gate: #B45309;
  --color-blocked: #B91C1C;

  --font-display: "Plus Jakarta Sans", "Space Grotesk", system-ui, sans-serif;
  --font-sans: "Inter", system-ui, -apple-system, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
}
```

---

## 3. Typography

| Role | Font Family | Weight & Scale | Usage |
| :--- | :--- | :--- | :--- |
| **Display (Grotesque)** | `Plus Jakarta Sans` (or `Space Grotesk`) | `600–700`, `-0.025em` tracking | Restaurant titles (`22–28px`), dish names (`14–15px`), receipt grand total (`20–24px`), section headers (`18px`). |
| **UI & Chat Body** | `Inter` | `400–500`, `1.55` leading | Genie conversation prose (`14px`), form controls (`14px`), scope chips (`12px`), error explanations (`12px`). |
| **Tabular Monospace** | `JetBrains Mono` | `400–600`, `font-variant-numeric: tabular-nums` | **Strictly** reserved for prices (`₹240`, `₹2,180`), ETAs (`28m`), tool latency (`42ms`), and `confirmation_id` (`cnf_9a4f...`). Never use monospace for prose or buttons. |

```css
.font-num {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
```

---

## 4. Asymmetric Desktop Layout & Mobile Fallback

### Desktop (`>= 1024px`)
Two-column asymmetric split inside `max-width: 1360px`, centered on `--canvas` with `24px` outer padding and `24px` column gutter:

- **Left Column (`flex: 1` / ~65% / `grid-cols-12` → `col-span-8`):**
  - Primary workspace: Streaming Genie Agent thread (or Restaurant Catalog / Group Order view).
  - Messages sit flush in an editorial reading column (`max-width: 68ch`) separated by subtle spacing and hairline rules—no bubble tails or avatars.
  - Composer pinned cleanly to the bottom edge with **Scope Boundary Chips** directly above the input field.
- **Right Column (`width: 380px` sticky / `col-span-4`, `top: 72px`):**
  - Receipt-style Cart card (`--surface`, `1px solid --border`, crisp tabular line totals, dashed horizontal rule between items and subtotal).
  - Below subtotal: high-value amber gate banner when `total > ₹2,000`, `confirmation_id` lock row after `preview_order`, and primary saffron CTA (`Place Order`).
  - Once an order is active, a compact vertical **SSE Order Timeline** (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) anchors directly beneath the receipt using `2px` hairline progress bars in `--safe`.

### Mobile (`< 1024px`)
- Single-column full-width layout (`padding: 16px`).
- Sticky bottom **Cart Pill** (`Items · ₹Total · ETA`) opens the receipt + SSE timeline in a crisp slide-up sheet (`--surface`, `1px` top hairline border, no backdrop blur clutter).

---

## 5. Agentic Trust Components

### 5.1 Scope Boundary Chips (Above Composer)
Compact, non-interactive guardrail pills pinned directly above the chat input so the user always sees what code-level rules are active:

- Diet: `Jain` / `Veg` / `Eggetarian` / `Non-Veg` → `--safe` text on `--safe-tint`, `1px` `--safe/25` border.
- Allergens: `No: Peanuts` / `No: Dairy` → `--blocked` text on `--blocked-tint`, `1px` `--blocked/25` border.
- Budget cap: `≤ ₹500` → `--ink` text on `--surface`, `1px` `--border`, numeric value in `.font-num`.
- High-value gate: `Confirm > ₹2,000` → `--amber` text on `--amber-tint`, `1px` `--amber/30` border.

### 5.2 Collapsible Ledger-Style Tool-Call Trace Rows
Every assistant turn renders tool calls as compact, single-line ledger rows beneath the reply (collapsed by default after completion, expanded cleanly while streaming):

- **Anatomy:** `[Status dot / label]` · `[Tool name]` · `[1-line human summary]` · `[Latency in .font-num]` · `[Chevron]`
- **Color coding:** `--safe` for `OK`, `--blocked` for domain rejection (`RESTAURANT_CLOSED`, `ALLERGEN_CONFLICT`, `DIET_VIOLATION`), `--amber` for `HIGH_VALUE_RECONFIRM_REQUIRED`.
- **Rule:** Never dump raw JSON blobs inline. Clicking a row expands a structured key-value mini-table (`arg → value` and `outcome`).

### 5.3 Subtle `motion` Transitions
Motion communicates state changes without spectacle:

- **Entrance (cards, messages, trace rows):** `initial={{ opacity: 0, y: 6 }}`, `animate={{ opacity: 1, y: 0 }}`, `transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}`.
- **Ledger row expand/collapse:** Height + opacity transition (`0.16s`).
- **Receipt total / confirmation swap:** Subtle `opacity` crossfade (`0.14s`)—no bouncy springs or overshoot.
- **SSE timeline step completion:** Linear width/color fill (`0.28s`) in `--safe`.
- Always respect `prefers-reduced-motion`.

---

## 6. Component Elevation & Radius Discipline

- **Borders over shadows:** Cards, drawers, and inputs use `1px solid var(--border)` on `--canvas` with zero default drop-shadow.
- **Border radius:** `8px` for cards/sheets, `6px` for buttons/inputs, `4px` for semantic status chips and scope badges. Never use oversized `rounded-3xl` pill containers for content blocks.
- **Spacing rhythm:** `4px` base unit (`8px` tight, `12px` intra-card, `16px` card padding, `24px` column gutter).
