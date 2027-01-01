# KnockScout

A mobile-first field canvassing and property intelligence platform built with React, MapLibre GL, and Vercel serverless functions. Designed for door-to-door sales teams, roofing contractors, and real estate professionals who need to identify properties, gather owner contact info, manage leads, and generate roof measurement reports -- all from the field.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Project Structure](#project-structure)
- [Features](#features)
  - [Interactive Map & Parcels](#interactive-map--parcels)
  - [Property Lists](#property-lists)
  - [Skip Tracing](#skip-tracing)
  - [Deal Pipeline (CRM)](#deal-pipeline-crm)
  - [Tasks & Scheduling](#tasks--scheduling)
  - [Email & SMS](#email--sms)
  - [GPS Path Tracking](#gps-path-tracking)
  - [Roof Inspector](#roof-inspector)
  - [Compass & Orientation](#compass--orientation)
  - [Notifications](#notifications)
  - [Data Sync](#data-sync)
  - [Forms (PDF Fill & Send)](#forms-pdf-fill--send)
- [API Endpoints](#api-endpoints)
- [Component Reference](#component-reference)
- [Utilities Reference](#utilities-reference)
- [Contexts & Hooks](#contexts--hooks)
- [Styling & Design System](#styling--design-system)
- [Deployment](#deployment)

---

## Architecture Overview

```
Browser (React SPA)
├── Leaflet Map + PMTiles vector parcels
├── Firebase Auth (email/password, Google)
├── Panels & Dialogs (lists, pipeline, leads, paths, settings, ...)
└── User data blob (localStorage + server sync)

Vercel Serverless Functions (/api/*)
├── Authenticated CRUD (lists, paths, pipelines, user-data)
├── Tile proxy with R2 caching
├── Skip trace integrations (BatchData, SkipSherpa, Tracerfy)
├── Roof analysis (Google Solar API, Sentinel imagery, Claude AI)
├── Web Push notifications
└── CSV export via Resend email

External Services
├── Firebase Auth (identity)
├── Vercel KV / Redis (persistent storage)
├── Cloudflare R2 (tile cache, imagery cache)
├── LandRecords.us (nationwide parcel vector tiles)
├── Google Solar API (roof imagery + DSM)
├── Esri World Imagery Wayback (historical satellite)
├── SPC/NOAA (hail event data)
├── Anthropic Claude (AI roof analysis)
├── Mapbox (geocoding)
├── Resend (transactional email)
└── BatchData / SkipSherpa / Tracerfy (skip tracing)
```

**Data flow:** The client authenticates via Firebase, then makes API calls to `/api/*` routes with a `Bearer` token. Serverless functions verify the token against Firebase, then read/write to Vercel KV. Heavy operations (tiles, imagery, reports) use Cloudflare R2 as a cache layer. User-scoped data (skip trace results, notes, templates, settings) syncs between `localStorage` and the server via a debounced merge mechanism.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, Vite, Tailwind CSS 3 |
| Map | MapLibre GL + react-map-gl |
| Basemap tiles | Google Map Tiles API (primary), Mapbox raster (fallback) |
| Parcel tiles | LandRecords vector PBF via `/api/tiles` (R2 cache) |
| UI primitives | Radix UI (Dialog), Lucide React icons, CVA (class-variance-authority) |
| Auth | Firebase Authentication (email/password + Google OAuth) |
| Backend | Vercel Serverless Functions (Node.js) |
| Storage | Vercel KV (Redis-compatible), Cloudflare R2 (S3-compatible) |
| Email | Resend API |
| PDF | PDFKit + Sharp (server-side image processing) |
| AI | Anthropic Claude (multimodal vision) |
| Push | Web Push API + web-push library |

---

## Getting Started

### Prerequisites

- Node.js 18+
- npm
- Firebase project (for auth)
- Vercel account (for deployment + KV)

### Installation

```bash
git clone <repo-url>
cd knockscout
npm install
```

### Development

```bash
npm run dev          # Vite dev server on http://localhost:3000
npm run dev:vercel   # Full Vercel dev (includes serverless functions)
npm run build        # Production build
npm run preview      # Preview production build
```

The Vite dev server proxies `/api` requests to the Vercel dev server and proxies `/__/auth` to Firebase for custom auth domain support.

---

## Environment Variables

Create a `.env.local` file. See `.env.example` for the full template.

### Firebase (required)

```
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
FIREBASE_API_KEY=              # Server-side token verification
```

### Parcel Tiles (required for map parcels)

```
LANDRECORDS_API_KEY=           # LandRecords.us API key
LANDRECORDS_TILE_URL=          # PBF tile endpoint URL
```

### Cloudflare R2 (required for tile/imagery caching)

```
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=parcel-tiles
```

### Vercel KV (required for data persistence)

```
KV_REST_API_URL=
KV_REST_API_TOKEN=
```

### Web Push Notifications (optional)

```
VITE_VAPID_PUBLIC_KEY=
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:you@example.com
```

### Roof Inspector (optional)

```
GOOGLE_SOLAR_API_KEY=          # Google Solar API for roof imagery
COPERNICUS_CLIENT_ID=          # Sentinel Hub historical imagery
COPERNICUS_CLIENT_SECRET=
ANTHROPIC_API_KEY=             # Claude AI for roof condition analysis
```

### Skip Tracing (optional, providers disabled by default)

```
BATCHDATA_API_KEY=             # BatchData skip tracing
USE_SKIPSHERPA=true            # Enable SkipSherpa
SKIPSHERPA_API_KEY=
USE_TRACERFY=true              # Enable Tracerfy
TRACERFY_API_KEY=
```

### Email (optional)

```
RESEND_API_KEY=                # Resend for transactional email
FORMS_FROM_EMAIL=              # From address for form/quote emails
```

### Quotes & Stripe (optional)

```
STRIPE_SECRET_KEY=             # Stripe Checkout for quote payments
STRIPE_WEBHOOK_SECRET=         # Webhook signing secret (endpoint: /api/stripe-webhook)
VITE_STRIPE_PUBLISHABLE_KEY=   # Client-side Stripe (future use; checkout is server-redirect)
```

Register the webhook in Stripe Dashboard for `checkout.session.completed` pointing to `https://your-domain/api/stripe-webhook`.

### Geocoding

```
VITE_MAPBOX_ACCESS_TOKEN=      # Mapbox geocoding (address search)
```

---

## Project Structure

```
knockscout/
├── api/                          # Vercel serverless functions
│   ├── lists.js                  # Property list CRUD + sharing
│   ├── paths.js                  # GPS path CRUD + sharing
│   ├── pipelines.js              # Deal pipeline CRUD + collaboration
│   ├── user-data.js              # Per-user JSON blob (settings, notes, etc.)
│   ├── tiles.js                  # Parcel tile proxy with R2 cache
│   ├── hail-events.js            # NOAA/SPC hail history with monthly cache
│   ├── solar-imagery.js          # Google Solar API roof imagery
│   ├── sentinel-imagery.js       # Historical satellite imagery (Esri Wayback)
│   ├── roof-report.js            # Full PDF roof measurement report
│   ├── skip-trace.js             # Skip tracing (Trestle/BatchData/SkipSherpa/Tracerfy)
│   ├── export-list.js            # CSV email export via Resend
│   ├── push-subscribe.js         # Web Push subscription management
│   ├── lib/pushUtils.js          # Shared push notification helpers
│   ├── validate-share-email.js   # Email validation for list/pipeline sharing
│   ├── public-lists.js           # Global public property lists
│   ├── firebase-init.js          # Firebase web config endpoint
│   └── firebase-auth-proxy.js    # Auth domain proxy for custom domains
│
├── src/
│   ├── main.jsx                  # Entry point: service worker, React root
│   ├── App.jsx                   # Root component: all state, map, panels
│   ├── index.css                 # Global styles + design system
│   │
│   ├── components/
│   │   ├── PMTilesParcelLayer.jsx  # Vector tile parcel rendering
│   │   ├── MapControls.jsx         # Map toolbar (zoom, compass, menu)
│   │   ├── AddressSearch.jsx       # Geocoding search bar
│   │   ├── CompassOrientation.jsx  # Device heading → map rotation
│   │   ├── NorthIndicator.jsx      # North arrow on rotated map
│   │   ├── PathTracker.jsx         # GPS path recording polyline
│   │   ├── ParcelDetails.jsx       # Property info panel
│   │   ├── ListPanel.jsx           # Property lists management
│   │   ├── ParcelListPanel.jsx     # Parcels within a list
│   │   ├── PathsPanel.jsx          # Saved GPS paths
│   │   ├── DealPipeline.jsx        # Kanban-style CRM board
│   │   ├── LeadsPanel.jsx          # Cross-pipeline lead browser
│   │   ├── LeadDetails.jsx         # Individual lead detail sheet
│   │   ├── SchedulePanel.jsx       # Calendar/agenda for tasks
│   │   ├── TasksPanel.jsx          # Task list panel
│   │   ├── RoofInspectorPanel.jsx  # Roof imagery + hail + reports
│   │   ├── SettingsPanel.jsx       # App settings
│   │   ├── EmailComposer.jsx       # Single email compose
│   │   ├── BulkEmailPreview.jsx    # Bulk email preview + send
│   │   ├── EmailTemplatesPanel.jsx # Email template editor
│   │   ├── TextTemplatesPanel.jsx  # SMS template editor
│   │   ├── PhoneActionPanel.jsx    # Call/SMS quick actions
│   │   ├── SkipTracedListPanel.jsx # Skip-traced contacts list
│   │   ├── ConvertToLeadPipelineDialog.jsx # Pipeline picker
│   │   ├── Login.jsx / SignUp.jsx / ForgotPassword.jsx # Auth UI
│   │   ├── PermissionPrompt.jsx    # Location/orientation permissions
│   │   ├── NotificationPrompt.jsx  # Push notification opt-in
│   │   ├── WelcomeTour.jsx         # First-run onboarding tour
│   │   ├── ErrorBoundary.jsx       # React error boundary
│   │   ├── MapOverlayPane.jsx      # Map HUD overlay
│   │   ├── ParcelLayer.jsx         # Legacy GeoJSON layer (unused)
│   │   └── ui/                     # Shared UI primitives
│   │       ├── button.jsx          # CVA-styled button
│   │       ├── dialog.jsx          # Radix dialog wrapper
│   │       ├── input.jsx           # Text input
│   │       ├── toast.jsx           # Toast notification system
│   │       └── confirm-dialog.jsx  # Programmatic confirm modal
│   │
│   ├── utils/
│   │   ├── lists.js                # API client: lists CRUD
│   │   ├── paths.js                # API client: paths CRUD + sharing
│   │   ├── pipelines.js            # API client: pipelines CRUD + permissions
│   │   ├── publicLists.js          # API client: public lists
│   │   ├── skipTrace.js            # Skip trace API + local storage
│   │   ├── skipTraceJobs.js        # Pending job tracking
│   │   ├── skipTracedList.js       # Skip-traced parcel list
│   │   ├── dealPipeline.js         # Local pipeline data + address helpers
│   │   ├── leadTasks.js            # Task CRUD, grouping, formatting
│   │   ├── emailTemplates.js       # Email template CRUD + tag replacement
│   │   ├── textTemplates.js        # SMS template CRUD
│   │   ├── exportList.js           # CSV generation
│   │   ├── parcelNotes.js          # Per-parcel notes
│   │   ├── settings.js             # App settings (get/update/defaults)
│   │   ├── userDataSync.js         # Bidirectional server sync
│   │   ├── pushNotifications.js    # Web Push subscribe/unsubscribe
│   │   ├── geoUtils.js             # Haversine distance, bounds check
│   │   └── pathSmoothing.js        # Kalman filter + path distance calc
│   │
│   ├── contexts/
│   │   ├── AuthContext.jsx         # Firebase auth provider + hooks
│   │   └── UserDataSyncContext.jsx # Data sync scheduler context
│   │
│   ├── hooks/
│   │   └── useDeviceHeading.js     # Device compass heading hook
│   │
│   ├── config/
│   │   └── firebase.js             # Firebase app + auth initialization
│   │
│   └── lib/
│       └── utils.js                # cn() classname merge helper
│
├── public/
│   └── sw.js                       # Service worker
│
├── package.json                    # Dependencies + scripts
├── vite.config.js                  # Vite config + dev proxies
├── vercel.json                     # Deployment config + function limits
├── tailwind.config.js              # Tailwind theme
├── postcss.config.js               # PostCSS pipeline
├── .env.example                    # Environment variable template
└── index.html                      # SPA shell
```

---

## Features

### Interactive Map & Parcels

**Files:** `src/App.jsx`, `src/components/PMTilesParcelLayer.jsx`, `src/components/MapControls.jsx`, `src/components/AddressSearch.jsx`, `api/tiles.js`

The map uses **MapLibre GL** (via `react-map-gl`) with compass-based rotation. Basemap imagery is loaded through **`/api/google-tiles-session`** (Google Map Tiles API — satellite, street, hybrid) with **Mapbox raster** as fallback when the Google key is missing or session creation fails.

Parcel boundaries are rendered from **vector tiles** (PBF) sourced from LandRecords.us, proxied through `api/tiles.js` which caches tiles in Cloudflare R2 for zero-egress re-serving. `PMTilesParcelLayer` adds the vector source same-origin (`/api/tiles`) for PWA reliability and handles hit-testing, selection highlighting, and list-color overlays.

Paid parcel-detail, occupancy, and bbox lookups share a Redis cache (`PARCEL_CACHE_ENABLED`, default on). Detail records live 60 days; occupancy and bbox maps live 30 days. Occupancy lookups are tap-only and capped at 50 uncached lookups per user per day; cache hits do not count. Auth is checked before any cached owner payload is returned.

**Map layers:**
- **Satellite / street / hybrid:** Google Map Tiles API (2x high-DPI), Mapbox fallback
- **Parcels:** Same-origin vector tile polygons with click interaction (zoom 15+)
- **Hail storm:** IEM NEXRAD radar overlay (feature-specific)
- **GPS paths:** Recorded polylines with glow effects
- **User location:** Custom arrow marker showing heading direction

**Address search** uses the Mapbox Geocoding API (`VITE_MAPBOX_ACCESS_TOKEN`) to fly the map to searched locations.

**Key files:** `src/hooks/useBasemapStyle.js`, `src/config/buildMapStyle.js`, `api/google-tiles-session.js`, `api/tiles.js`

### Property Lists

**Files:** `src/components/ListPanel.jsx`, `src/components/ParcelListPanel.jsx`, `src/utils/lists.js`, `api/lists.js`

Users create named lists and add parcels to them from the map. Lists are stored in Vercel KV, scoped to the authenticated user. Features include:

- Create, rename, and delete lists
- Add/remove parcels (single or multi-select)
- Highlight up to 20 lists on the map simultaneously (color-coded)
- Share lists with other users by email
- Bulk skip trace all parcels in a list
- Export lists as CSV (emailed via Resend)
- View parcels within a list with expandable property details

The API (`api/lists.js`) supports GET/POST/PATCH/DELETE with Firebase token auth. Shared lists appear in recipients' list panels with a "shared with you" indicator.

### Skip Tracing

**Files:** `src/utils/skipTrace.js`, `src/utils/skipTraceJobs.js`, `src/utils/skipTracedList.js`, `api/skip-trace.js`

Skip tracing looks up property owner contact information (phone numbers, emails, mailing addresses). Three providers are supported:

1. **BatchData** -- primary provider, async job-based
2. **SkipSherpa** -- opt-in (`USE_SKIPSHERPA=true`)
3. **Tracerfy** -- opt-in (`USE_TRACERFY=true`)

The flow: submit parcel data to the skip trace API, receive a job ID, poll for completion, then store results locally and sync to the server. Results include phone numbers and emails with verification status and primary contact indicators. Users can manually add/edit/remove contacts after skip tracing.

### Deal Pipeline (CRM)

**Files:** `src/components/DealPipeline.jsx`, `src/components/LeadsPanel.jsx`, `src/components/LeadDetails.jsx`, `src/components/ConvertToLeadPipelineDialog.jsx`, `src/utils/dealPipeline.js`, `src/utils/pipelines.js`, `api/pipelines.js`

A Kanban-style CRM board for managing leads through customizable stages. Key features:

- Multiple pipelines with custom columns/stages
- Drag-and-drop lead movement between stages (or dropdown selection on mobile)
- Convert any parcel to a lead with one tap
- Lead detail sheets with contact info, tasks, and "Go to Pipeline" navigation
- Pipeline sharing/collaboration with other users
- Edit mode for renaming columns, reordering, and deleting
- Cross-pipeline lead search and filtering (LeadsPanel)
- Time-in-stage tracking

Pipelines are stored in Vercel KV via `api/pipelines.js`. Lead status changes trigger Web Push notifications to pipeline collaborators.

### Tasks & Scheduling

**Files:** `src/components/TasksPanel.jsx`, `src/components/SchedulePanel.jsx`, `src/components/SchedulePicker.jsx`, `src/utils/leadTasks.js`

Tasks are attached to leads and can optionally be scheduled with a date/time. Features include:

- Create, edit, complete, and delete tasks on any lead
- Schedule tasks with date/time picker
- Calendar/agenda view (SchedulePanel) showing tasks by day
- Task deadline reminders (15m, 30m, or 1h before) via push notifications
- Tasks grouped by pipeline in the global task list
- "View on calendar" from task context menus

### Email & SMS

**Files:** `src/components/EmailComposer.jsx`, `src/components/BulkEmailPreview.jsx`, `src/components/EmailTemplatesPanel.jsx`, `src/components/TextTemplatesPanel.jsx`, `src/components/PhoneActionPanel.jsx`, `src/utils/emailTemplates.js`, `src/utils/textTemplates.js`, `api/export-list.js`

Template-based email and SMS communication with property owners:

- **Email templates** with merge tags (owner name, address, etc.) and WYSIWYG editing
- **Single email** composer pre-filled from template + parcel data
- **Bulk email** to entire lists with preview before sending
- **SMS templates** with merge tags, launched via `sms:` protocol
- **Phone actions** panel for quick call/text from skip trace results
- **CSV export** of lists emailed to the user via Resend

### GPS Path Tracking

**Files:** `src/components/PathTracker.jsx`, `src/components/PathsPanel.jsx`, `src/utils/paths.js`, `src/utils/pathSmoothing.js`, `api/paths.js`

Record walking/driving routes while canvassing:

- One-tap start/stop recording from the map toolbar
- Real-time path rendering with glow animation
- Kalman filter smoothing for clean GPS tracks
- Distance calculation (miles or km based on settings)
- Save, rename, delete, and share paths
- Toggle path visibility on the map
- Click a path to center the map on it
- Paths stored server-side with sharing support

### Roof Inspector

**Files:** `src/components/RoofInspectorPanel.jsx`, `api/solar-imagery.js`, `api/sentinel-imagery.js`, `api/hail-events.js`, `api/roof-report.js`

Property roof analysis toolkit for roofing contractors:

- **Current Roof Image** -- high-res top-down imagery from Google Solar API, with interactive zoom/pan
- **Historical Satellite Timeline** -- yearly satellite images from Esri World Imagery Wayback, centered on the selected property with a crosshair overlay
- **Hail History** -- NOAA SPC hail events near the property, grouped by year with expandable details. Uses monthly caching (completed months cached 180 days, current month 24 hours) to handle 2025+ data efficiently
- **AI Roof Analysis** -- Claude multimodal vision assessment of roof condition
- **Roof Measurement Report** (in development) -- full PDF report with facet diagrams, measurements, and material estimates using Google Solar DSM/GeoTIFF data

### Compass & Orientation

**Files:** `src/components/CompassOrientation.jsx`, `src/components/NorthIndicator.jsx`, `src/hooks/useDeviceHeading.js`

Device compass integration for map orientation:

- `useDeviceHeading` hook reads device orientation events and provides a smoothed heading via a subscription API (no per-tick React re-renders)
- `CompassOrientation` rotates the MapLibre map to match the user's heading imperatively via `map.setBearing()`
- Compass stays active during map panning (rotation persists even when auto-centering pauses)
- Tapping the compass button toggles orientation; user map interaction pauses auto-centering but keeps orientation
- `NorthIndicator` shows a north arrow when the map is rotated

### Notifications

**Files:** `src/components/NotificationPrompt.jsx`, `src/utils/pushNotifications.js`, `api/push-subscribe.js`, `api/lib/pushUtils.js`

Web Push notifications for collaborative features:

- Push subscription management via VAPID keys
- Notifications for: list shares, pipeline shares, lead status changes, task deadline reminders
- Configurable notification settings (master toggle, per-feature toggles)
- Settings hidden when master notification toggle is off

### Data Sync

**Files:** `src/utils/userDataSync.js`, `src/contexts/UserDataSyncContext.jsx`, `api/user-data.js`

Bidirectional sync between `localStorage` and the server:

- **Local-first:** All user data (skip trace results, notes, templates, settings, tasks) is stored in `localStorage` for instant access
- **Server sync:** On login, the server blob is merged into local storage. Changes are debounced (~1.5s) and PATCHed to `/api/user-data`
- **Merge strategy:** `mergeBlobToLocal` handles key-by-key merging to avoid overwriting concurrent changes
- `UserDataSyncProvider` context exposes `scheduleSync()` for any component to trigger a sync after local writes

### Forms (PDF Fill & Send)

**Files:** `src/components/forms/*`, `src/lib/forms/*`, `src/utils/forms.js`, `src/workers/pdfFlatten.worker.js`, `api/forms.js`, `api/forms-upload.js`, `api/forms-send.js`

A lightweight "upload PDF → place fields → fill → email flattened PDF" workflow. Opened from the hamburger menu as a full-screen panel (no router), the Forms panel runs in three views:

1. **List** (`FormsPanel`) — grid of the user's templates with page count, last used, and actions (Open, Fill, Delete).
2. **Builder** (`FormBuilderView`, lazy) — renders the PDF with `pdfjs-dist`, virtualizes pages via `IntersectionObserver` (only visible pages get a canvas to keep 50-page PDFs responsive), and lets the user drag `Text` / `Date` / `Checkbox` / `Signature` chips from the left palette onto a page. Placed fields are move/resize-able via `FieldOverlay`, and selecting one exposes a label + required flag panel.
3. **Fill** (`FormFillView`, lazy) — re-renders the PDF and overlays real `<input>` elements on top of each field. Signature fields open `SignaturePadModal` which lazy-imports `signature_pad` (device-pixel-ratio scaled, pointer events for mobile Safari). Send prompts for recipient + subject + message, flattens the PDF in `src/workers/pdfFlatten.worker.js` using `pdf-lib`, and POSTs the base64 result to `/api/forms/send`.

**Storage.** Original PDFs land in Cloudflare R2 at `forms/{uid}/{templateId}/original.pdf` (via `api/forms-upload.js`, owner-scoped read). Template JSON lives in Vercel KV under `user_form_templates`, and `FormSubmission` records in `user_form_submissions` — both follow the same single-array/filter-by-ownerId convention as `api/lists.js`.

**Coordinates.** Field rectangles are stored as fractions of the page (`x, y, width, height ∈ [0, 1]`) in [`src/lib/forms/coords.js`](src/lib/forms/coords.js) so rendering stays resolution-independent. `pctToPx` is used for on-screen overlays; the worker uses `pctToPdfPoints` (bottom-left origin) when drawing onto pdf-lib pages.

**Bundle cost.** Only `FormsPanel` + `src/utils/forms.js` + `src/lib/forms/*` live in the main bundle (~1 KB gz). Everything heavy — `pdfjs-dist`, `pdf-lib`, `signature_pad`, the builder/fill views, and the flatten worker — is dynamically imported and ships in its own chunk, triggered only when the user opens Forms.

**Limits.** Source PDF uploads are capped at ~4 MB (Vercel JSON body limit; enforced at ≤6 MB server-side). The flattened outgoing PDF is capped at 8 MB. `signature_pad` scales the canvas to `devicePixelRatio` and uses pointer events so touch and stylus signatures work on mobile Safari.

**Adding a new field type.** Four places to touch:

1. [`api/forms.js`](api/forms.js) — add the `type` string to `ALLOWED_FIELD_TYPES`.
2. [`src/components/forms/FormBuilderView.jsx`](src/components/forms/FormBuilderView.jsx) — add a `PALETTE` entry with a `defaultSize` and a lucide icon.
3. [`src/components/forms/FormFillView.jsx`](src/components/forms/FormFillView.jsx) — extend `FillField` with a branch that renders the right input.
4. [`src/workers/pdfFlatten.worker.js`](src/workers/pdfFlatten.worker.js) — extend the `for (const field of msg.fields)` loop with a drawer (text, image, line, etc.) using `pctToPdfPoints` for the PDF-space rectangle.

The icon on `FieldOverlay` is looked up from `FIELD_ICON` in [`src/components/forms/FieldOverlay.jsx`](src/components/forms/FieldOverlay.jsx) — add an entry there too for a palette preview.

---

## API Endpoints

All endpoints require `Authorization: Bearer <Firebase ID token>` unless noted. On localhost, dev bypass tokens are accepted: `dev-bypass` (User A, `dev@localhost`) and `dev-bypass-2` (User B, `dev2@localhost`). In the Settings panel (dev builds), **Local dev user** switches persona and reloads the app.

| Method(s) | Endpoint | Description |
|-----------|----------|-------------|
| GET/POST/PATCH/DELETE | `/api/lists` | Property lists CRUD + sharing (supports `?limit=&cursor=` pagination) |
| GET/POST/PATCH/DELETE | `/api/leads` | Leads CRUD + sharing (paginated) |
| GET/POST/PATCH/DELETE | `/api/paths` | GPS paths CRUD + sharing |
| GET/POST/PATCH/DELETE | `/api/pipelines` | Deal pipelines CRUD + collaboration (paginated) |
| GET/POST/PATCH/DELETE | `/api/tasks` | Team task CRUD (assignments, lead/deal links) |
| GET/POST/PATCH/DELETE | `/api/tasks` | Standalone tasks (paginated) |
| GET/PATCH | `/api/user-data` | Per-user synced blob — versioned (`__version`/`__baseVersion`), delta PATCH |
| GET/POST/PATCH/DELETE | `/api/quotes`, `/api/quote-templates` | Quotes + templates |
| POST | `/api/quotes-send` | Email a quote (rate-limited per user) |
| GET/POST/PATCH/DELETE | `/api/photo-reports`, `/api/report-templates` | Photo reports + templates |
| POST | `/api/photo-reports-generate` | Build report PDF → R2 (returns presigned URL) |
| POST | `/api/photo-reports-send` | Email a photo report (rate-limited) |
| GET/POST/DELETE | `/api/photos` | Photo metadata + presigned upload/download |
| GET/POST/DELETE | `/api/deal-files`, `/api/lead-files` | File attachments — presigned PUT (`action: 'presign'`) / GET (`?format=url`), base64 fallback |
| GET/POST/PATCH/DELETE | `/api/forms` | Form templates |
| POST/GET | `/api/forms-upload` | Form PDF upload/download (R2) |
| POST | `/api/forms-send` | Email flattened PDF (rate-limited, template-ownership checked) |
| POST/GET/DELETE | `/api/forms-invite` | Form share invites |
| GET/POST | `/api/public-form`, `/api/public-quote`, `/api/public-report`, `/api/public-report-photo` | Public token access (no auth, IP rate-limited) |
| POST | `/api/client-preview-link` | Signed preview links for quotes/reports |
| GET/POST/PATCH/DELETE | `/api/teams` | Team management |
| GET/POST | `/api/tags` | Tag registry |
| GET | `/api/activity`, `/api/feed`, `/api/notifications` | Activity + notification feeds |
| GET | `/api/tiles?z=&x=&y=` | Parcel vector tile (PBF), R2-cached, IP rate-limited |
| GET | `/api/parcel` | Parcel lookup (auth required, IP rate-limited, Redis cache 60 days) |
| GET | `/api/parcel-bbox` | Tap occupancy / bbox lookup (auth required, Redis cache 30 days, 50 uncached lookups/user/day) |
| GET | `/api/google-tiles-session` | Basemap session token (IP rate-limited) |
| GET | `/api/hail-events?lat=&lng=` | Hail history near coordinates |
| GET | `/api/solar-imagery`, `/api/sentinel-imagery`, `/api/eagleview-imagery` | Roof imagery providers (IP rate-limited) |
| POST | `/api/roof-report` | PDF roof measurement report (auth + rate-limited; returns presigned R2 URL) |
| POST | `/api/skip-trace` | Skip trace (auth, per-user daily quota, batch cap) |
| POST | `/api/export-list` | Email CSV export to the signed-in user (auth + rate-limited) |
| POST/DELETE | `/api/push-subscribe` | Web Push subscription management |
| POST | `/api/validate-share-email` | Check share recipient (auth + rate-limited) |
| POST | `/api/stripe-webhook` | Stripe webhook (signature-verified) |
| POST | `/api/migrate-infra` | Infra migrations (secret + admin allowlist) |
| GET | `/api/firebase-init`, `/api/firebase-auth-proxy` | Firebase config/auth-domain proxy |
| GET | `/api/cron-task-reminders` | Vercel Cron — task reminders (requires `CRON_SECRET`) |

---

## Component Reference

### Map & Interaction

| Component | Purpose |
|-----------|---------|
| `PMTilesParcelLayer` | Decodes PBF vector tiles, renders parcel polygons, handles click/selection, list color overlays |
| `MapControls` | Floating toolbar: zoom in/out, recenter, compass toggle, multi-select, path recording, hamburger menu |
| `AddressSearch` | Geocoding search bar (Mapbox API), fly-to on result selection |
| `CompassOrientation` | Reads device heading, sets Leaflet map bearing via `leaflet-rotate` |
| `NorthIndicator` | SVG north arrow displayed when map is rotated |
| `PathTracker` | Renders active GPS recording as a polyline with glow effects |
| `MapOverlayPane` | Transparent overlay for map HUD elements |

### Panels & Dialogs

| Component | Purpose |
|-----------|---------|
| `ParcelDetails` | Property info panel with owner details, actions (add to list, skip trace, convert to lead, roof inspector) |
| `ListPanel` | CRUD for property lists, highlight on map, share, bulk actions |
| `ParcelListPanel` | Browse parcels within a selected list, expand for details/actions |
| `DealPipeline` | Kanban board with draggable leads, custom columns, pipeline switcher, sharing |
| `LeadsPanel` | Search/filter/sort leads across all pipelines |
| `LeadDetails` | Lead detail sheet: contact info, tasks, "Go to Pipeline" button |
| `PathsPanel` | View/rename/share/delete GPS paths, click to center on map |
| `SchedulePanel` | Calendar/agenda view for scheduled tasks |
| `TasksPanel` | Global task list grouped by pipeline |
| `RoofInspectorPanel` | Roof imagery, hail history, AI analysis, report generation |
| `SettingsPanel` | App preferences (map style, distance units, notifications, data management) |
| `EmailComposer` | Single email composition with template merge |
| `BulkEmailPreview` | Preview and send bulk emails to a list |
| `EmailTemplatesPanel` / `TextTemplatesPanel` | Template editors for email and SMS |
| `PhoneActionPanel` | Quick call/text actions from phone numbers |
| `SkipTracedListPanel` | Browse all skip-traced contacts |
| `ConvertToLeadPipelineDialog` | Pipeline picker when converting parcel to lead |
| `WelcomeTour` | First-run onboarding walkthrough |

### Auth

| Component | Purpose |
|-----------|---------|
| `Login` | Sign-in modal (email/password + Google) |
| `SignUp` | Registration modal |
| `ForgotPassword` | Password reset form |
| `PermissionPrompt` | Location/orientation permission request UX |
| `NotificationPrompt` | Push notification opt-in prompt |

---

## Utilities Reference

| Module | Purpose |
|--------|---------|
| `lists.js` | API client for `/api/lists` -- `fetchLists`, `createList`, `updateList`, `deleteList`, `validateShareEmail` |
| `paths.js` | API client for `/api/paths` -- `fetchPaths`, `createPath`, `renamePath`, `sharePath`, `deletePath` |
| `pipelines.js` | API client for `/api/pipelines` -- `fetchPipelines`, `createPipeline`, `updatePipeline`, `deletePipeline`, permission helpers |
| `skipTrace.js` | Skip trace API calls + local contact storage -- `skipTraceParcels`, `pollSkipTraceJobUntilComplete`, `getSkipTracedParcel`, `saveSkipTracedParcel`, `updateSkipTracedContacts` |
| `skipTraceJobs.js` | Track pending skip trace jobs -- `addSkipTraceJob`, `getSkipTraceJob`, `getPendingSkipTraceJobs` |
| `dealPipeline.js` | Local pipeline helpers -- `loadLeads`, `saveLeads`, `addLead`, `isParcelALead`, `getFullAddress`, `formatTimeInState` |
| `leadTasks.js` | Task CRUD and scheduling -- `addLeadTask`, `toggleLeadTask`, `getLeadTasks`, `getAllTasks`, `groupOpenTasksByPipeline` |
| `emailTemplates.js` | Email template CRUD + `replaceTemplateTags` with merge field support |
| `textTemplates.js` | SMS template CRUD |
| `exportList.js` | `listToCsv` -- convert list data to CSV string |
| `parcelNotes.js` | Per-parcel note storage -- `getParcelNote`, `saveParcelNote` |
| `settings.js` | App settings with defaults -- `getSettings`, `updateSettings`, `DEFAULT_SETTINGS` |
| `userDataSync.js` | Server sync engine -- `loadUserData`, `saveUserData`, `scheduleUserDataSync`, `mergeBlobToLocal` |
| `pushNotifications.js` | Web Push -- `subscribeToWebPush`, `unsubscribeWebPush`, `showLocalNotification` |
| `geoUtils.js` | `distanceInMiles`, `isPointInBounds` |
| `pathSmoothing.js` | Kalman filter for GPS, `smoothPath`, `totalDistanceMiles`, `totalDistanceKm` |
| `publicLists.js` | API client for public (non-user-scoped) lists |

---

## Contexts & Hooks

### `AuthContext` (`src/contexts/AuthContext.jsx`)

Provides Firebase authentication state to the entire app.

**Value:** `currentUser`, `getToken`, `login`, `signup`, `signInWithGoogle`, `logout`, `resetPassword`, `loading`, and in dev only: `devPersona`, `switchDevPersona`, `DEV_PERSONA_A`, `DEV_PERSONA_B`.

In dev mode, skips Firebase and uses a synthetic user from `localStorage` key `knockscout_dev_persona` (`1` = User A + `dev-bypass`, `2` = User B + `dev-bypass-2`). Serverless functions on localhost resolve those tokens to distinct `uid`/`email` for testing sharing.

### `UserDataSyncContext` (`src/contexts/UserDataSyncContext.jsx`)

Wraps the app to provide `scheduleSync()` -- a debounced function that PATCHes the local user data blob to the server. Any component that writes to localStorage should call `scheduleSync()` afterward.

### `useDeviceHeading` (`src/hooks/useDeviceHeading.js`)

Custom hook that returns the device's compass heading (smoothed). Used by `App.jsx` to feed `CompassOrientation`. Handles iOS permission prompts for `DeviceOrientationEvent`.

---

## Styling & Design System

The app uses a **glassmorphism / "liquid glass"** design language defined in `src/index.css`:

- **`.map-panel`** -- base panel class with frosted glass backdrop blur, translucent backgrounds, and subtle borders
- **`.liquid-glass`** -- glassmorphic effect for map controls and overlays
- **`.fullscreen-panel`** -- mobile-first full-screen dialogs that become centered modals on desktop
- **CSS custom properties** -- HSL color tokens following the shadcn/ui convention (`--background`, `--primary`, `--destructive`, etc.)
- **`.map-panel-header-toolbar`** -- flex layout for panel headers with title + actions pattern
- **Scrollbar hiding** -- `.scrollbar-hide` utility for clean mobile UX
- **Safe area insets** -- `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` throughout for iPhone notch/home bar support

Map-specific styles handle selection states and Leaflet control overrides.

---

## Deployment

The app deploys to **Vercel** with automatic builds on push to `main`.

> **Plan requirement:** this project ships ~50 serverless functions (one per
> `api/*.js` file), which exceeds the Hobby plan's 12-function limit. Deploying
> requires a **Vercel Pro** plan (or consolidating functions into routers).

### Vercel Configuration

`vercel.json` configures:

- **Function timeouts:** Heavy endpoints (tiles, imagery, reports) get extended `maxDuration` and memory
- **Rewrites:** Firebase auth proxy routes (`/__/firebase/init.json`, `/__/auth/*`) and an SPA catch-all (everything except `/api/*` serves `index.html`)
- **CORS headers** on `/api/*` (optionally restricted via the `ALLOWED_ORIGINS` env var handled in `api/lib/cors.js`)
- **Security headers:** HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`
- **Caching:** immutable long-cache for `/assets/*`; `no-cache` for `index.html` and `sw.js` so deploys roll out immediately

### Required Vercel Integrations

1. **Vercel KV** -- Redis-compatible key-value store for all persistent data
2. **Environment variables** -- All variables from `.env.example` plus Firebase client config

### Deploy

```bash
# Via Vercel CLI
vercel

# Or push to main for automatic deployment
git push origin main
```

### Post-Deploy Checklist

- [ ] Firebase Auth domain includes your Vercel deployment URL
- [ ] All environment variables are set in Vercel dashboard
- [ ] Vercel KV is provisioned and connected
- [ ] R2 bucket exists with correct CORS policy
- [ ] VAPID keys generated (`npx web-push generate-vapid-keys`) if using push notifications

---

## License

MIT
