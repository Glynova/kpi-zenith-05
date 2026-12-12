<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

<!-- LOVABLE:END -->

- "Made from" components for every item type live in bundle_components (quantity stored in the component's stock unit, variant required when the component has variants); consumption_mode on products decides sale-time deduction (on_sale) vs batch production via produce_made_from (on_production). Why: one engine instead of separate recipe/bundle paths; legacy bill_of_materials stays for existing recipes.
- Add-on groups are shared per business (addon_groups → addon_options → addon_option_components, linked via product_addon_groups); selected options are snapshotted in sale_item_addons and their ingredients deducted by the post_sale_addons trigger when a sale posts. Why: one reusable group serves many items and history keeps the price/cost at sale time.
- Costing method (business or item) can only change while the affected items hold no stock or open cost layers; enforced by DB trigger guard_costing_method_change. Why: past FIFO layers and running averages must never be reinterpreted under another method.
- Item-level costing_method overrides business_settings.costing_method everywhere costs are taken (apply_cost_layers, complete_sale). Why: the item form sets it intentionally.
- Workspace headers use PageHeader with stacked text/actions below desktop; filters use page-toolbar and actions use page-actions. Why: shared layouts prevent action groups from squeezing titles or overflowing small screens.
- Workspace visual styling is token-first in `src/styles.css` (Tailwind v4 `@theme` HSL mappings); dark is the default and `.light` preserves the alternate theme. Reuse shared `surface-card`, PageHeader, StatCard, form, button, badge and table primitives rather than adding page-specific colors. Why: consistent KPIOptiva styling across modules without changing business behavior.
- Public, workspace, admin and affiliate headers use BrandIdentity and the shared official SVG path artwork, including its wordmark; inverse marks always-dark surfaces. Why: portal branding must preserve the supplied artwork without font substitutions while navigation remains independent.
- Invitation links and invite OAuth callbacks use `APP_URL`, sourced from `VITE_PUBLIC_APP_URL` with `https://daraven.com` as fallback; server-generated links prefer server-side `APP_URL`, never the browser origin. Invite password signup uses the native `inviteSignup` TanStack server function to validate token status, expiry and email, create a confirmed user with server-only admin credentials, sign in, and accept with the stored role before redirecting to the production dashboard; normal public signup still confirms email. Resending a pending invite rotates its token and returns a link on `APP_URL`. Why: only a valid invite may bypass email confirmation, and every invite joins the intended existing workspace without a separately deployed Edge Function.

always review the roadmap.md plan and folder before startworking. update that MD file as a working document if you make changes that would impact the truthfulness of that document.

- Commerce channels (Shopify, marketplaces, CJ, storefront) feed existing sales/reservations/inventory_movements via one idempotent ingest RPC; commerce schema goes only in the Drizzle stream and tokens live encrypted in a service-role-only table. Why: one inventory/tax/audit truth and no secret exposure (see docs/commerce-architecture.md).
- POS QR intents are server-created, business-scoped, and bound to one sale at the exact recorded total; only trusted server roles may write them. Why: caller-controlled amounts or references must not settle an unrelated sale.
- Team seats, high discounts, batch balances, recipe/add-on edits, returns, and register lifecycle are enforced by database policies or triggers, not UI checks alone. Why: clients can bypass presentation-layer controls.
- Referral analytics use partner/day-scoped visitor hashes and expose only partner-owned counts. Why: repeat clicks should not inflate attribution or reveal visitor details.
- CSV and BIR `.DAT` exports neutralize formula-leading text through shared text-cell rules. Why: untrusted business names must not execute as spreadsheet formulas.
- POS QR polling reconciles provider settlement before local expiry, including expired rows; payment edits retain verified bindings; expired trials cannot grant paid seats; receipt emails prefer frozen snapshots with saved-tax fallback on legacy deployments; signed image sources refresh before expiry. Why: hardening must preserve collected payments, historical receipts, valid seat allowances, and lazy-loaded images.
