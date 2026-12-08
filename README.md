# TripSplit

**TripSplit** is a responsive, collaborative group trip planner with a multi-stop route builder, live shared expense tracking, multi-currency conversion, and a strictly deterministic debt-settlement engine—wired for **Supabase (Auth, PostgreSQL, Row Level Security & Realtime)** and deployed on **Render** (with deployment support for **Vercel** and **Netlify**).

Built for travelers logging expenses on phones on the move as well as group organizers coordinating multi-leg itineraries, mid-trip joiners, and early departures.

---

## Core Features

### 1. Trip & Group Management
- **Create & Join Trips**: Create trips with name, origin, destination, start/end dates, primary travel mode, and base currency, or join an existing trip via `?join=CODE` invite link or join code.
- **Authentication, Privacy & Trip Isolation**:
  - Supports **Supabase Auth** (email/password sign-in/sign-up and guest sign-in when enabled) alongside `owner_id`, `member_user_ids`, and `userId` tracking on trips and members.
  - Enforces **per-browser trip isolation** (`localStorage` known-trip tracking) and SQL Row Level Security (RLS) so unrelated users' trips and budgets are not exposed by default, while letting visitors explicitly open the sample trip via **Load Demo Trip** (`trip_amalfi_2026`).
- **Role-Based Permissions**:
  - **Trip Admin**: Edit trip settings, convert trip base currency, add/edit members, set join and exit timestamps, override timeline exclusions on upfront/past expenses, and close/reopen the trip.
  - **Member**: View shared balances, insert/reorder route stops, log expenses, inspect itemized splits, and mark settlement transfers.
- **Automatic Persistence & Real-Time Multi-User Sync**:
  - **Supabase Mode (Production / Render / Vercel / Netlify)**: Uses Supabase PostgreSQL with optimistic `version` compare-and-swap (CAS) locking and Supabase Realtime (`postgres_changes`) subscriptions for live updates without race conditions or overwrite loss.
  - **Automatic Local / Full-Stack Fallback**: When `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are not configured yet (e.g. local preview), TripSplit automatically uses the local Express + SSE backend (`npm run dev`) or a `localStorage` + `BroadcastChannel` browser fallback on static previews so the UI never crashes.

### 2. Multi-Stop Route Planner
- **Unlimited Stops & Mid-Route Insertion**: Start with Origin and Destination and insert intermediate stops between any two stops (`Insert stop here`), edit arrival/departure dates & times and notes, reorder stops, or remove stops cleanly.
- **Per-Leg Travel Modes**: Choose **Car / Cab**, **Bus**, **Train**, **Flight**, **Bike / 2W**, or **Walking** independently for every leg between consecutive stops.
- **Interactive Google Maps & Places (with Graceful Fallback)**: Powered by `@vis.gl/react-google-maps` when `VITE_GOOGLE_MAPS_API_KEY` is provided, falling back cleanly to manual stop input and "Open in Google Maps" route links when omitted or rate-limited.

### 3. Expense Tracking & Deterministic Accounting Engine
- **Low-Tap Expense Entry**: Log Stay, Food, Transport, Activities, Shopping, or Other expenses, link expenses to a route stop, flag upfront bookings, and choose **Equal** or **Exact** splits.
- **100% Deterministic Integer Math**: All splitting, rounding, net balance calculation, and settlement simplification run purely in deterministic TypeScript (`src/shared/accounting.ts`) using integer minor units—never via an LLM.

### 4. End-of-Trip Analysis & Smart Settlement
- **Minimized Settlement Plan**: Cancels circular debts (`A -> B -> C -> A`) and nets mutual balances into the minimum number of direct transfers.
- **Interactive Visual Breakdown**: Category Breakdown donut chart, Day-Wise Spending Trend bars, and Paid vs. Consumed comparison chart.
- **Close Trip & Export Summary**: Lock expenses with **Close Trip & Settle**, toggle individual transfers as settled, or copy a plain-text settlement summary to share with the group.

---

## Extra Features Implemented

- **Searchable Trip Switcher**: Filter across active and closed trips instantly by trip name, route, or join code (`src/components/TripSwitcher.tsx`).
- **Live Multi-Currency Switcher & Base Currency Conversion**: Preview balances, charts, and settlements in 11 currencies (`USD`, `EUR`, `GBP`, `INR`, `JPY`, `CAD`, `AUD`, `THB`, `SGD`, `CHF`, `AED`) with editable FX rates, or let a Trip Admin convert and persist the trip's base currency while preserving exact-split sums.
- **Optional Stop & Food Inspiration (`/api/suggestions`)**: Strictly isolated from financial math and protected by graceful error/retry handling when external AI keys or rate limits are unavailable.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons, `@vis.gl/react-google-maps`
- **Auth, Database & Realtime**: Supabase Auth & `@supabase/supabase-js` (PostgreSQL + RLS + Realtime `postgres_changes`) with Express/SSE & browser `localStorage`/`BroadcastChannel` fallback
- **Shared Accounting Core**: Pure deterministic TypeScript (`src/shared/accounting.ts`)
- **Build & Deploy**: Vite 8, Render, `vercel.json`, `netlify.toml`, `tsx`, `node:test`

---

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables (optional for local preview)**
   ```bash
   cp .env.example .env
   ```
   TripSplit runs immediately out of the box even with placeholder keys. To enable live Supabase Auth + PostgreSQL + Realtime:
   - Create a Supabase project, configure Authentication providers (Email and/or Anonymous Sign-Ins), and run your SQL schema and RLS policies in the **Supabase SQL Editor**.
   - Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env` (or Render / Vercel / Netlify environment variables).

3. **Start the development server**
   ```bash
   npm run dev
   ```
   Opens on `http://localhost:3000`.

4. **Run automated unit tests**
   ```bash
   npx tsx --test tests/accounting.test.ts tests/repository.test.ts
   ```

5. **Type-check and build for production**
   ```bash
   npm run lint
   npm run build
   ```

---

## Deploying to Render, Vercel, or Netlify

- **Render**: Connect the GitHub repository as a web service using `npm run build` and set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and optional `VITE_GOOGLE_MAPS_API_KEY` / `GEMINI_API_KEY` environment variables.
- **Vercel & Netlify**: Both `vercel.json` and `netlify.toml` are preconfigured with SPA routing fallback (`/* -> /index.html`) and `npm run build` outputting `dist/`:
  - **Vercel**: Import the repo, add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and (optionally) `VITE_GOOGLE_MAPS_API_KEY` in **Project Settings -> Environment Variables**, and deploy.
  - **Netlify**: Connect the repo (`netlify.toml` auto-configures `npm run build` and `dist`), set the same `VITE_*` environment variables in **Site configuration -> Environment variables**, and deploy.

---

## Environment Variables

| Variable | Scope | Required | Purpose |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | Client (`VITE_`) | For Supabase prod | Supabase project URL (`https://...supabase.co`). Falls back locally if unset. |
| `VITE_SUPABASE_ANON_KEY` | Client (`VITE_`) | For Supabase prod | Supabase public anonymous key (paired with Auth and PostgreSQL RLS). |
| `VITE_GOOGLE_MAPS_API_KEY` | Client (`VITE_`) | No | Enables interactive Google Maps route pins & Places stop autocomplete. |
| `GEMINI_API_KEY` | Server only | No | Enables optional destination/food stop ideas via `POST /api/suggestions`. Never exposed to client code or used in math. |
| `PORT` / `APP_URL` | Server | No | Local Express dev server configuration (default port `3000`). |

---

## How Late-Joiner, Early-Leaver & Deterministic Settlement Logic Work

All accounting runs identically in `src/shared/accounting.ts`:

1. **Integer Minor-Unit Precision**: Every monetary value is stored and computed in integer minor units (cents for `USD`/`EUR`, whole yen for `JPY`) to eliminate floating-point rounding drift.
2. **Timeline Eligibility (`isMemberTimelineEligible`)**:
   - **Mid-Trip Joiners**: If an expense's `occurredAt` is earlier than `member.joinedAt`, that member is excluded by default (`not_joined_yet`).
   - **Early Leavers**: If `member.leftAt` is set and `occurredAt` is after `member.leftAt`, that member is automatically excluded (`already_left`).
   - **Trip Admin Override**: A Trip Admin (verified on both client and repository/server layers) can override timeline exclusions per expense via `overriddenMemberIds` (e.g., for an upfront group villa booking).
3. **Partial Participation & Payer Netting**:
   - Only checked & eligible participants (plus Admin overrides) receive a split share.
   - If the payer is also a participant, their own share counts toward `consumedMinor`, and their net position is `paidMinor - consumedMinor`—so a payer is never owed money by themselves.
4. **Largest-Remainder Rounding**:
   - Equal splits across $n$ sorted eligible participants allocate $\lfloor \text{amount} / n \rfloor$ minor units to each person and distribute the remaining $r = \text{amount} \bmod n$ minor units (`+1` each) deterministically across the first $r$ sorted participants. Shares always sum strictly to `amountMinor`.
5. **Circular Debt Cancellation (`computeSettlementPlan`)**:
   - Aggregating net positions (`paidMinor - consumedMinor`) across all expenses cancels circular debts (`A -> B -> C -> A` equal loop nets to `0` transfers).
   - Creditors (`netMinor > 0`) and debtors (`netMinor < 0`) are sorted descending by magnitude and greedily matched to minimize total settlement transfers.

---

## Screenshots & 2-Minute Demo Walkthrough

### Screenshots
Add captured screenshots to `docs/screenshots/` before pushing to GitHub (or paste images directly into your GitHub README editor):

- `docs/screenshots/01-overview.png` — Overview Dashboard (KPIs, live balances, searchable trip switcher, currency selector)
- `docs/screenshots/02-route-planner.png` — Multi-Stop Route Planner (mid-route insertion, per-leg travel modes, Google Maps route preview)
- `docs/screenshots/03-expense-late-joiner.png` — Log Expense Modal (late-joiner exclusion & Trip Admin override)
- `docs/screenshots/04-settlement-charts.png` — End-of-Trip Settlement & Spending Charts (minimized transfers)

### Screenshot Checklist
- [ ] **Overview Dashboard** (mobile + desktop): Hero card, KPI summary, live balances, searchable Trip Switcher, and currency selector.
- [ ] **Multi-Stop Route Planner**: Intermediate stop inserted mid-route, mixed leg travel modes (`Car`, `Train`, `Flight`), and route map preview.
- [ ] **Expense Modal (Timeline & Split)**: Expense dated before a mid-trip joiner's arrival showing automatic exclusion + Trip Admin override toggle.
- [ ] **End-of-Trip Settlement**: Category Breakdown, Day-Wise Trend, Paid vs. Consumed charts, and minimized transfer list with `Settled` toggle.

### 2-Minute Demo Walkthrough
1. **0:00–0:25 — Overview, Auth & Roles**: Sign in or continue as guest (or click **Load Demo Trip** for *Amalfi & Coastal Tuscany*). Highlight the KPI cards, Liam (late joiner), Priya (early leaver), and switch **Acting as** between *Maya Patel (Trip Admin)* and *Arjun Nair (Member)* to show role-gated controls.
2. **0:25–0:55 — Multi-Stop Route Edits**: Open **Route**, click **Insert stop here** between Positano and Amalfi, add a scenic stop, and switch the leg mode to **Train**—showing instant map/timeline updates.
3. **0:55–1:30 — Late Joiner, Override & Uneven Split**: Open **Log Expense**, enter `$10.00` split among 3 members (`$3.34 / $3.33 / $3.33` exact rounding), and show how dating an expense on Day 1 excludes Liam unless Maya (Trip Admin) toggles **Include anyway**.
4. **1:30–2:00 — Multi-Currency & Smart Settlement**: Switch the currency selector from `EUR` to `USD`, then open **Settle Up** to showcase circular debt simplification, category/daily charts, **Mark as settled**, and **Copy Summary**.
