# Full-Stack Web & Native App Architecture Playbook

A generic blueprint for high-reliability, privacy-first web apps paired with an iOS native shell (e.g., TanStack Start / Next.js / Vite + Capacitor).

Here is the complete tech stack powering this project:

1. Core Framework & Language
- React 19 (`react` ^19.2.0, `react-dom` ^19.2.0)
- TypeScript 5.8 (`strict` mode with exact optional property types)
- Vite 7 (`vite` ^7.3.1) with `@cloudflare/vite-plugin` and `@vitejs/plugin-react`
- Bun (local package manager, runtime, and fast test runner)

2. Full-Stack Routing & Server Runtime
- TanStack Start v1 (`@tanstack/react-start`, `@tanstack/react-router`)
  - File-based SSR and SSG routing under `src/routes/`
  - Type-safe backend RPCs via `createServerFn`
  - Targets edge runtimes (Cloudflare Workers / `workerd`) via Nitro

3. Native Mobile Shell (iOS)
- Capacitor 8 (`@capacitor/core`, `@capacitor/ios`, `@capacitor/app`)
- Native Plugins:
  - `@capacitor/haptics` (tactile button feedback)
  - `@capacitor/status-bar` & `@capacitor/splash-screen`
  - Native StoreKit plugin for Apple In-App Purchases
- Architecture: HTTPS hosted-origin shell (`server.url`) so web and backend updates ship live without waiting for App Store binary reviews.

4. UI, Styling & Design System
- Tailwind CSS v4 (`@tailwindcss/vite` ^4.2.1) using native CSS `@theme` tokens in `src/styles.css`
- Radix UI Primitives (Dialog, Select, DropdownMenu, Popover, Tabs, Collapsible, Tooltip, etc.)
- Shadcn UI component pattern with `class-variance-authority` and `tailwind-merge`
- Lucide React (icons)
- Recharts (financial net worth, asset allocation, and bridge charts)
- Sonner (device-safe toast notifications) & Vaul (mobile drawer sheets)

5. Data Fetching & Caching
- TanStack Query v5 (`@tanstack/react-query`)
  - Suspense-first route loaders (`ensureQueryData`)
  - Tiered caching (`staleTime: 10m` for reference data, `2m` for financial records)
  - Preloading on intent (`defaultPreload: "intent"`)

6. Backend, Database & Auth

- Google OAuth: File-scoped Google Drive access (`drive.file`) + Google Picker for connected spreadsheets
- Cloudflare KV: Entitlement cache (`PRO_STATUS`) for instant verification of Apple/Paddle subscriptions



8. Testing & Quality Assurance
- Bun Test (`bun test` for unit tests and math parsing)
- Playwright (`@playwright/test` for multi-viewport web and simulated iOS device flows)
- ESLint 9 + Prettier

---

## 1. Hybrid Native Shell & Deployment Model

- **Hosted Origin over Bundled Web**: Configure the iOS shell (Capacitor/Cordova) to load an HTTPS hosted origin (`server.url`) rather than compiling a static local web bundle.
  - *Why*: Allows you to deploy bug fixes, features, and UI updates instantly to users without waiting for Apple App Store review cycles. A new binary build is only required when native plugins, iOS permissions, or Swift code change.
- **Hydration Guards for Native Plugins**: Never invoke device plugins (Haptics, Biometrics, StoreKit, Push, Keyboard) during SSR or before browser DOM hydration. Wrap all plugin calls in `Capacitor.isNativePlatform()` and execute only inside post-mount hooks or event handlers.
- **Stale Chunk Recovery**: When you deploy a new web release, existing active tabs and WebViews will throw 404s on lazy-loaded split chunks.
  - Install a small recovery script in the HTML `<head>` before bundle modules, and replicate it in the root error boundary.
  - Trap chunk load errors, trigger a reload, but guard it with a 15-second `sessionStorage` timestamp to prevent infinite reload loops if a network failure occurs.

---

## 2. iOS Safe Areas, Dynamic Island & Mobile Inputs

- **Single Safe-Area Source of Truth**:
  - Apply `env(safe-area-inset-*)` CSS variables once at the root layout/body.
  - Never scatter manual padding across random child components—this creates duplicate padding or clipped headers.
- **Dynamic Island & Floating Menus (Critical)**:
  - Floating overlays (Radix Select, Comboboxes, Dropdowns, Tooltips, Popovers) default to viewport coordinates and will render under the iPhone Dynamic Island or status bar (`y: 0`).
  - Always enforce `collisionPadding` that reads `--safe-area-inset-top` (minimum 48–59px on modern iPhones) and clamp container heights:
    `max-h-[var(--radix-select-content-available-height)] overflow-y-auto`.
- **Toast & Notification Clearance**:
  - Floating alerts and toast notifications (e.g. Sonner) set to `top-center` or `top-right` collide directly with the Dynamic Island. Add top safe-area offset (`calc(12px + env(safe-area-inset-top))`) or dock notifications to the bottom on mobile viewports.
- **Mobile Keyboard & Visual Viewport**:
  - When the iOS virtual keyboard opens, `window.innerHeight` does not resize consistently, but `window.visualViewport` does.
  - Dialogs and bottom action sheets should bind their scrollable container height to `visualViewport.height` and keep action/submit buttons sticky at the bottom of the scroll area.
- **Locale-Agnostic Numeric Inputs**:
  - Set `inputMode="decimal"` on mobile inputs for numeric entry.
  - Parse inputs so both dots (`.`) and commas (`,`) are recognized as decimal separators without corrupting the stored floating-point value.
  - Add inline arithmetic parsing (`+ - * /`) directly in amount fields so users never have to leave the app to use a calculator.

---



## 4. Privacy, Security & Multi-Tenant Boundaries

- **Zero Telemetry in Authenticated Zones**:
  - Keep third-party session recording and analytics scripts (Microsoft Clarity, Hotjar, Google Analytics) strictly off authenticated dashboards and app screens. Use them only on public landing pages or documentation.
- **Strict Invitee / Member Linking**:
  - If users can invite partners or members via email, never grant data access upon user sign-up alone.
  - Enforce email verification (`email_confirmed_at IS NOT NULL` or Google SSO identity proof) before claiming invitation tokens or joining workspaces to prevent account takeover.
- **Lock Internal Database Helper Functions**:
  - Any database functions that modify balances, delta counters, or internal queues must revoke `EXECUTE` privileges from `PUBLIC`, `anon`, and untrusted `authenticated` roles. Run them only via verified server functions or `service_role`.
- **Ephemeral Sandbox / Demo Mode**:
  - Provide a zero-friction demo experience by routing guest sessions to an in-memory or ephemeral storage adapter pre-populated with realistic fictional data.
  - Ensure demo sessions clear real auth cookies upon entry to eliminate accidental leakage between test and real accounts.

---

## 5. Performance & Data Fetching

- **Eliminate Query Waterfalls**:
  - Never make page-level tab queries wait on a top-level `useUser()` or `useContext()` hook before flipping `enabled: true`.
  - Pass essential context (e.g. `workspaceId`, `householdId`) down through root layout loaders and route context so child queries fire immediately in parallel.

- **Preload on Intent**:
  - Enable route preloading on link hover/touch (`defaultPreload: "intent"`). Tab switches render from memory instantly.

---

## 6. Native In-App Purchases (StoreKit) vs. Web Billing

- **Server-Side Receipt Verification**:
  - Never grant premium entitlements on the client from StoreKit purchase success responses.
  - Send the StoreKit JWS transaction payload to your backend, verify the cryptographic signature with Apple, confirm unexpired status, and record the entitlement server-side.
- **Apple App Store Rule 3.1.1 Compliance**:
  - On iOS native builds, never mount web payment buttons (Stripe, Paddle) or link directly to web checkout flows.
  - Resolve the host platform after hydration: show StoreKit on iOS; show Stripe/Paddle on web.
- **Honour-System UI Guards**:
  - Pro/Premium status checks should label features or gently prompt upgrades, but failing to reach the billing server should never crash or lock the user out of their own free data.

---

## 7. Internationalization (i18n) & Content

- **Decouple Language from Formatting**:
  - Keep the UI translation dictionary (English, Dutch, German, French, etc.) completely independent from number and date formatting preferences. A user may read English but prefer European date (`DD/MM/YYYY`) and number (`1.234,56`) formatting.
- **Zero-Cost Multi-Language Content**:
  - Rather than spending AI tokens at runtime or during SSR to translate blog posts and docs, use a translation script in a CI/CD pipeline (e.g., GitHub Actions on push to `content/*.md`).
  - Translate the markdown files into static subfolders (`/de/blog/`, `/nl/blog/`) so translated pages are fast, crawlable for SEO, and incur $0 in ongoing credit or API costs.