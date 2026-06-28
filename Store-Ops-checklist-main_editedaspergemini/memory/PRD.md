# QSR OpsTracker — PRD (v4)

## Overview
Operations Tracking Platform for Quick Service Restaurants with multi-store operations, dynamic checklists, shift-based assignments, geofencing, escalating alerts, blind audits, training library, and date-range analytics. Cross-platform Expo mobile app with FastAPI + MongoDB backend.

## v5 (this iteration) — Modules 6 (deployment readiness) + Owner expansion + Standalone Audit Engine + Offline visual tick

### Module 1 (extended) — Super User Expansion
- Owner can now create additional Owner / Super-User accounts via `/manage-managers` (new "ADD OWNER / SUPER USER" section). Backend `POST /api/owner/owners` enforces existing-owner authentication.

### Module 2 (extended) — Offline Visual Tick
- New `markOptimisticComplete(taskId, date)` in `offlineQueue.ts` persists optimistic completions in AsyncStorage. Staff index merges these with server-completed tasks → instant tick mark renders even with no network. A `⏳ SYNC PENDING` sub-label clarifies the state. Cleared automatically once the server confirms via next refresh.
- Same wiring applied to camera.tsx (photo path) — if upload fails on network error, photo + payload queued and task ticked locally.

### Module 3 (extended) — Standalone Audit Checklists with Dynamic Inputs
- New `audit_checklists` collection — Owner/Manager-built templates with items of `input_type ∈ {boolean, numeric, text}`. Owner templates can be global (empty store_ids) or scoped; Manager templates must scope to their stores.
- `POST /audit-checklists`, `GET /audit-checklists`, `GET /audit-checklists/{id}`, `DELETE /audit-checklists/{id}`.
- Execution: `POST /audit-checklists/submit` with `responses[]` containing per-item values. Submissions stored in `audit_submissions` with date + ISO timestamp + auditor identity + geofence proximity.
- New Manager screens: `/manage-audit-checklists.tsx` (CRUD), `/execute-audit.tsx` (perform an audit).
- Manager **Audit tab** redesigned with 3-mode segmented header: **SPOT** (reconciliation against staff checklist), **CUSTOM** (run a standalone audit template), **HISTORY** (timestamped feed via `/api/audits/all`).
- Owner sees every audit (reconciliation + standalone) across all stores; managers see audits only in their scoped stores.

### Module 6 — Deployment Architecture
- Codebase is cross-platform Expo SDK 54. The same source tree compiles for **Web** (Owner/Manager dashboards via Metro web), **Android** (APK via EAS), and **iOS** (App Store via EAS).
- No iOS-specific code was removed. `expo-camera`, `expo-location`, `expo-document-picker`, `expo-video` all support iOS, Android, and Web. `react-native-webview` retained for PDF rendering. `Platform.OS === "web"` branches retained for browser-specific rendering paths.
- Deployment trigger: use the Emergent **Publish** button. After publish, generate APK/IPA via the in-app EAS build flow.

---

## v4 — Major architectural expansion across 5 modules

### Module 1 — RBAC Hardening & Store Mapping
- Stores create / delete → OWNER ONLY tier (manager UI buttons hidden; backend enforces `require_role("owner")`).
- Store deletion is password-protected (owner re-enters their own PIN).
- Owner can map managers to specific stores via `/manage-managers`.
- Manager dashboard, alerts, staff list, checklists list are filtered to mapped stores only.
- Staff add UI restricts managers to assigning their own stores; designation dropdown ("Store Partner" / "Store Manager").

### Module 2 — Dynamic Task Input Engine
- Task `task_type` ∈ `photo` | `boolean` | `numeric` (new field, default `photo`, backward-compatible migration).
- **Boolean**: prominent YES / NO buttons; NO requires non-empty reason (server-enforced 400).
- **Numeric**: keypad input with optional unit (°C, ₹, kg…) plus optional min/max guardrails.
- Cross-midnight retained (`23:00 → 01:00`).
- Offline-first: `AsyncStorage` queue (`src/services/offlineQueue.ts`) holds failed submissions; auto-drains on Staff index mount and via Sync button. Pending count surfaces in geofence banner badge.
- All new strings wrapped in i18n (EN/HI).

### Module 3 — Manager Blind Audit & Reconciliation
- New `/manager/audit` tab — manager picks store + checklist, marks each task OK / FAIL with optional note. Records auditor location + geofence flag.
- New `/api/manager/reconciliation?store_id=…&date=…` endpoint compares Staff completions vs Manager audit row-by-row with a `conflict` flag.

### Module 4 — Escalation Matrix & CSV Export
- New alert types: `task_failure` (boolean=No) and `task_overdue` (window expired with no completion). All alerts now carry `target_role`, `acknowledged`, `escalated` flags.
- Background tasks (asyncio in `lifespan`):
  - `overdue_detector` (60s) — creates dedupe-keyed overdue alerts.
  - `alerts_scanner` (60s) — auto-escalates manager-targeted alerts older than 30 min → `escalated=true`, `target_role=owner`.
- Alerts UI: ACKNOWLEDGE button per alert + ESCALATED badge in red.
- `/api/manager/analytics/export` returns RFC-4180 CSV with all completion data over date range.
- Removed legacy "opening / midshift / closing" time blocks fully — drill-down uses Date Range → Store → Checklist → Day → Submission timeline. Checklist passes 100% only when ALL tasks complete.

### Module 5 — Integrated Training Module
- Owner / Manager: `/manage-training` form supports PDF / Image / Video upload (base64 stored in `training` collection). Category dropdown + free-text new category.
- Staff: bottom-tab **TRAINING** — accordion grouped by category, in-app native viewer (Image native, PDF via WebView/iframe, Video via `expo-video` `VideoView`).

## Tech Stack
- Frontend: Expo SDK 54, Expo Router, TypeScript, expo-document-picker, expo-video, expo-image-picker, react-native-webview, AsyncStorage.
- Backend: FastAPI w/ `lifespan` background workers, MongoDB (Motor), JWT (PyJWT), bcrypt.
- Localization: in-memory dict (EN / HI) persisted via AsyncStorage.

## Roles
- **Owner** — single super-admin (`+919999900000` / `9999`). Sole authority to create/delete stores and create managers; sees all alerts including escalated.
- **Manager** — `+919999900001` / `1234`. Scoped to mapped stores; can perform spot audits, ack alerts, upload training.
- **Staff** — tagged to one or more stores; shift-based login.
  - `+919999900002` / `1111` — Indiranagar + JP Nagar (Store Partner).
  - `+919999900003` / `2222` — JP Nagar only (Store Manager).

## Mocks / Not Production-Ready (Highlighted)
- SMS-OTP login still MOCKED — backend uses static PIN/bcrypt check (no Twilio/MSG91 integration). Future P1.
- Push notifications still MOCKED via `expo-notifications` local scheduling. Remote FCM/APNs requires EAS dev build. Future P2.
- Background geofencing still MOCKED via foreground location check. True bg requires EAS build. Future P2.

## Testing
- Backend: `pytest /app/backend/tests/test_qsr_v3.py /app/backend/tests/test_qsr_v4.py` — 37/37 pass for v4 (per test_reports/iteration_6.json).
- Frontend: Not exhaustively tested for v4 modules in this iteration — queue for next round.

## Tech Stack
- Frontend: Expo SDK 54, Expo Router, TypeScript
- Backend: FastAPI, MongoDB (Motor), JWT (PyJWT), bcrypt
- Auth: Phone (E.164) + 4-digit PIN → JWT (7-day expiry), expo-secure-store
- Geofencing: expo-location foreground (Haversine, 50m radius)
- Camera: expo-camera (back-facing, gallery picker disabled)
- Notifications: expo-notifications local scheduling (task-open + overdue critical priority)
- Localization: in-memory dict (EN / HI; "local" language stored generically) persisted via AsyncStorage

## Roles & Shift Login
- **Manager** (`+919999900001` / `1234`) — sees all stores, all checklists, all analytics.
- **Staff** are tagged to **multiple stores**. On login they pick which store they're working at today → **starts a shift session**. Tasks shown filtered by that shift's store. Ending the shift returns to store picker.
  - Staff 1 — `+919999900002` / `1111` — assigned to *both* Indiranagar & JP Nagar.
  - Staff 2 — `+919999900003` / `2222` — assigned only to JP Nagar.

## Data Models (MongoDB)
- **users**: id, name, phone, pin_hash, role, store_ids[]
- **stores**: id, name, address, latitude, longitude, radius_meters
- **checklists**: id, name, store_id, active
- **tasks**: id, checklist_id, title_en, title_local?, time_block, start_hour, end_hour, store_id, mandatory_photo, active
  - Cross-midnight supported: `start_hour > end_hour` wraps past midnight (e.g., 23→01).
- **shifts**: id, user_id, store_id, started_at, ended_at
- **completions**: id, task_id, checklist_id, user_id, store_id, shift_id, photo_base64?, lat, lng, inside_geofence, completed_at, on_time
- **alerts**: id, type (geofence_bypass), title, message, store_id, user_id, created_at, resolved

## Key Features (v2)
### Staff Execution App
- Phone+PIN brutalist numpad login (auto language select EN/HI)
- **Shift picker** — multi-store staff pick today's store → starts a shift session
- Today's tasks scoped to active shift's store, grouped by Opening / Mid-shift / Closing
- **Cross-midnight tasks** rendered with `(+1d)` indicator
- **Status states**: green DONE, red OVERDUE, red LOCKED (outside geofence), orange PENDING
- Sticky geofence banner (inside / outside w/ distance / denied)
- Camera-only capture (no gallery), live timestamp + user-name watermark
- One-tap flow: tap task → camera → capture → submit → back to list
- **Local notifications**: scheduled at task-window-open (default sound) + at window expiry if incomplete (priority MAX, vibration). Recompute on every focus.
- End-shift button → terminates shift, cancels notifications

### Manager Command Dashboard
- Today's dashboard (overall %, per-store, per time-block)
- **Date-range Analytics** with `Today / 7d / 30d / custom` presets and 3 views:
  - **Store**: completed vs expected, on-time %, photo compliance %
  - **Checklist**: drilled by checklist (which checklists are weakest)
  - **Employee**: per-staff metrics across the range
- Task Creator: pick Store → pick (or create) Checklist → fill title (EN req, local optional) → time window (cross-midnight allowed) → mandatory photo toggle
- Alert Center (geofence bypasses)
- Employee Ledger

## Backend Endpoints (all `/api` prefixed)
- `POST /auth/login`, `GET /auth/me`
- `GET /stores`, `POST /stores`
- `GET /staff/my-stores`, `POST /staff/shifts/start`, `POST /staff/shifts/end`, `GET /staff/shifts/current`
- `GET /staff/tasks` (requires active shift; returns `in_window`/`overdue`), `POST /staff/tasks/complete`
- `GET /manager/checklists`, `POST /manager/checklists`
- `POST /manager/tasks`, `GET /manager/tasks`
- `GET /manager/dashboard`
- `GET /manager/analytics?view=store|checklist|employee&start_date=&end_date=`
- `GET /manager/alerts`, `GET /manager/employees`

## Known Constraints (Expo Go)
- Background geofencing & FCM push: require EAS dev build (currently foreground only, hooks ready).
- Custom notification sound files require dev build (using system-default + critical priority).
- Camera capture preview unavailable on web preview (mobile-only).
