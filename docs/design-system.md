# Daraven Design System (Locked — Approved Baseline)

> [!IMPORTANT]
> **DO NOT CHANGE** this design system (fonts, colors, fluid type scale, radii, shadows, or theme structure in `src/styles.css`) — **even when pulling, rebasing, or merging incoming code** — unless explicitly approved by the project owner.
>
> If an incoming pull modifies `src/styles.css` typography or palette tokens (e.g., switching fonts to `Manrope` or replacing Slate & Cobalt tokens), preserve this approved baseline and ask the owner before adopting any visual token changes.

Source of truth: `src/styles.css`

## 1. Visual Style & Modes
- **Aesthetic:** Minimalist Slate & Electric Cobalt SaaS/ERP — hairline `1px` borders, subtle flat card elevation, `tabular-nums` on figures, and deep navy/cobalt hero cards.
- **Light Mode (Default):** `:root, .light`
- **Dark Mode (Paired):** `.dark`

## 2. Fonts
Loaded from Google Fonts in `src/styles.css`:
- **Workspace / App UI:** `Montserrat` (`400–800`, fallback `ui-sans-serif, system-ui, sans-serif`)
  - `--font-sans`: `"Montserrat", ui-sans-serif, system-ui, sans-serif`
  - `--font-display`: `"Montserrat", ui-sans-serif, system-ui, sans-serif`
  - `--font-mono`: `"Montserrat", ui-sans-serif, system-ui, sans-serif`
- **Public & Landing Pages (`.public-jakarta` scope only):** `Plus Jakarta Sans` (`400–800`)
- **Headings (`h1`–`h4`):** weight `700`, letter-spacing `-0.025em`, `text-wrap: balance`, `overflow-wrap: anywhere`
- **Dark mode body:** `letter-spacing: 0.01em`
- **Numeric alignment:** `.tabular-nums` (`font-variant-numeric: tabular-nums`)

## 3. Text Sizes & Fluid Type Scale
Scales fluidly from `320px` mobile to `1440px` desktop:

| Utility Class | Token | Size (`clamp`) | Line Height |
| --- | --- | --- | --- |
| `.shop-hero-fluid` | `--text-fluid-hero` | `clamp(1.625rem, 1.32rem + 1.5vw, 2.35rem)` (~26px → 37.6px) | `1.12` |
| `.shop-title-fluid` | `--text-fluid-title` | `clamp(1.25rem, 1.08rem + 0.9vw, 1.75rem)` (~20px → 28px) | `1.18` |
| `.shop-section-fluid` | `--text-fluid-section` | `clamp(1rem, 0.94rem + 0.35vw, 1.1875rem)` (~16px → 19px) | `1.3` |
| `.shop-body-fluid` | `--text-fluid-body` | `clamp(0.875rem, 0.84rem + 0.16vw, 0.96875rem)` (~14px → 15.5px) | `1.55` |
| `.shop-caption-fluid` | `--text-fluid-caption` | `clamp(0.75rem, 0.72rem + 0.14vw, 0.8125rem)` (~12px → 13px) | `1.4` |

### Root Accessibility Text-Scale Classes
- `html.text-scale-normal`: `16px`
- `html.text-scale-large`: `18px`
- `html.text-scale-xl`: `20px`

### Mobile Input Zoom Guard (`max-width: 639.98px`)
`input` (excluding checkbox, radio, range, file, color), `select`, and `textarea` use `font-size: 16px` to prevent iOS Safari auto-zoom on focus.

## 4. Color Tokens (Raw HSL Triplets — use `hsl(var(--token))`)

| Token | Light Mode (`:root, .light`) | Dark Mode (`.dark`) |
| --- | --- | --- |
| `--background` | `210 40% 98%` (`#F8FAFC`) | `222 47% 8%` (`#0B1120`) |
| `--foreground` | `222 47% 11%` (`#0F172A`) | `210 40% 98%` (`#F8FAFC`) |
| `--card` | `0 0% 100%` (`#FFFFFF`) | `222 44% 13%` (`#131C31`) |
| `--card-foreground` | `222 47% 11%` | `210 40% 98%` |
| `--popover` | `0 0% 100%` | `222 44% 15%` (`#162038`) |
| `--popover-foreground` | `222 47% 11%` | `210 40% 98%` |
| `--primary` | `221 83% 53%` (`#2563EB`) | `217 91% 60%` (`#3B82F6`) |
| `--primary-foreground` | `0 0% 100%` | `0 0% 100%` |
| `--navy` | `222 47% 11%` (`#0F172A`) | `222 48% 7%` (`#090E1A`) |
| `--gold` | `38 92% 50%` (`#F59E0B`) | `38 92% 50%` (`#F59E0B`) |
| `--gold-foreground` | `222 47% 11%` | `222 47% 8%` |
| `--secondary` | `214 100% 97%` (`#EFF6FF`) | `217 33% 17%` (`#1E293B`) |
| `--secondary-foreground` | `224 76% 48%` (`#1D4ED8`) | `212 96% 78%` (`#93C5FD`) |
| `--muted` | `210 40% 96%` (`#F1F5F9`) | `217 33% 17%` (`#1E293B`) |
| `--muted-foreground` | `215 19% 35%` (`#475569`) | `215 20% 65%` (`#94A3B8`) |
| `--accent` | `214 95% 93%` (`#DBEAFE`) | `217 33% 21%` |
| `--accent-foreground` | `224 76% 40%` (`#1E40AF`) | `212 96% 78%` |
| `--destructive` | `0 72% 51%` (`#DC2626`) | `0 91% 71%` (`#F87171`) |
| `--destructive-foreground` | `0 0% 100%` | `222 47% 8%` |
| `--success` | `142 76% 36%` (`#16A34A`) | `142 69% 58%` (`#4ADE80`) |
| `--success-foreground` | `0 0% 100%` | `222 47% 8%` |
| `--warning` | `32 95% 44%` (`#D97706`) | `43 96% 56%` (`#FBBF24`) |
| `--warning-foreground` | `0 0% 100%` | `222 47% 8%` |
| `--border` / `--divider` | `214 32% 91%` (`#E2E8F0`) | `217 33% 21%` (`#263349`) |
| `--input` | `214 32% 88%` | `217 33% 24%` |
| `--input-bg` | `0 0% 100%` | `222 44% 14%` |
| `--ring` | `221 83% 53%` (`#2563EB`) | `217 91% 60%` (`#3B82F6`) |
| `--pill-active` | `222 47% 11%` (`#0F172A`) | `217 91% 60%` (`#3B82F6`) |
| `--pill-active-foreground` | `0 0% 100%` | `0 0% 100%` |

*(Public landing page `.daraven-landing` preserves its scoped `--dl-*` variables: `#0A6CFF`, `#12A8FF`, `#F8F8FF` light bg, `#030A2A` dark bg.)*

## 5. Radii, Spacing & Shadows
- **Radii:** `--radius-sm: 6px`, `--radius-md: 8px`, `--radius-lg: 10px`, `--radius-xl` / `--radius: 12px` (`.shop-card`), `--radius-2xl: 14px` (`.shop-navy-card`, `.shop-navy-metallic-card`), `--radius-3xl: 16px`
- **Page Gutter (`.shop-page-gutter`):**
  - Inline: `clamp(1.25rem, 3.8vw, 3rem)` (`20px → 48px`)
  - Block: `clamp(1.5rem, 3vw, 2.25rem)` (`24px → 36px`)
- **Shadows:**
  - Light: `--shadow-card: 0 1px 2px rgba(15, 23, 42, 0.04)`, `--shadow-card-hover: 0 8px 20px -6px rgba(15, 23, 42, 0.08)`, `--shadow-fab: 0 10px 24px -6px rgba(37, 99, 235, 0.36)`, `--shadow-navy: 0 10px 24px -8px rgba(15, 23, 42, 0.22)`
  - Dark: `--shadow-card: 0 1px 2px rgba(2, 6, 23, 0.35)`, `--shadow-card-hover: 0 10px 24px -6px rgba(2, 6, 23, 0.55)`, `--shadow-fab: 0 10px 26px -6px rgba(59, 130, 246, 0.42)`, `--shadow-navy: 0 12px 28px -8px rgba(2, 6, 23, 0.6)`

## 6. Motion & Shared UI Primitives
- **Motion:** Card hover lifts `-2px` (`160ms cubic-bezier(0.16, 1, 0.3, 1)`), button press scales to `0.98` (`120ms`). All transitions respect `prefers-reduced-motion`.
- **Shared primitives (`src/components/shop-ui.tsx`):** `PageStage`, `BackHeader`, `GroupCard`, `ListRow`, `IconTile`, `StatusPill`, `FilterPills`, `SearchField`, `PrimaryButton`, `FabPill`, `ActionBar`, `ShopLoadingState`, `ShopErrorState`, `ShopEmptySearchState`, and `AppNavShell`.
