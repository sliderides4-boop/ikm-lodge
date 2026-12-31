# IKM Lodge — Booking Management System
**IKM Software | v1.2.0 | Built for small lodges and guesthouses**

A complete working MVP with guest and staff interfaces. React + Vite, Lucide icons and Motion provide the frontend. FastAPI is the Python service. Production storage is Supabase PostgreSQL and staff authentication is Supabase Auth. Cloudflare Workers runs the Python API and serves the built React assets on the same origin; no Cloudflare database is used.

## Try it now (Windows)

1. If using the source repository rather than the packaged ZIP, install Node 24, run `npm ci --prefix frontend` and `npm run build --prefix frontend` first. Make sure Python 3.12 or newer is installed.
2. Double-click **START_DEMO.bat**. The first run installs the small local Python dependencies and opens the browser at `http://127.0.0.1:8000`.
3. Choose dates, find a room, make a sample reservation and save the reference.
4. Click **Staff portal**. Demo credentials: `admin@demo.local` / `demo-lodge-2026`.

This is a local demo. Sample room data and reservations live only in memory and disappear when the server stops. No live reservations, credentials, payments, data uploads or AI inference calls are made. The local server listens only on loopback. Do not use demo mode on a public server. On macOS/Linux run `bash START_DEMO.sh`. No Node installation is required just to run the bundled demo.

## Premium v1.2 upgrade
- Licensed free Pexels stock photographs and editorial responsive design. Demo images are clearly labeled illustrative.
- Staff photo gallery: choose up to five images directly from a device, client-side resize, authenticated server-side decoding/re-encoding (metadata stripped), JPEG storage and guest gallery.
- Immersive first-person sample room: Scandinavian Light Bedroom by vinish.dev (CC BY 4.0), vendored as a compressed original asset with pinned SHA-256 verification. No external viewer or upstream model fetch. Three.js renders the recoloured interior, true eye-level walking and collision boundaries, camera look, guided walking routes, a minimap and interactive furnishing details. The sample is not a scan of an actual property. See /asset-credits.html.
- 14-day occupancy planner, walk-in reservations, guest room-detail galleries and price/capacity sorting.
- Existing database users: apply supabase/upgrade_v1_2.sql once; it adds two non-destructive fields and a restricted public-read photo bucket. Fresh projects apply schema.sql then upgrade_v1_2.sql. Staff photos are intended for publication; never upload private documents.
- Render Python origin includes Pillow for photo processing; the alternate native Python Worker configuration needs image-processing support added before photo uploads. The Render/Cloudflare gateway path supports the full upgrade.

## Included features

- Guest website with date and guest count search, available rooms, room types, beds, en-suite filter, amenities, price per night and stay total.
- Real server-side reservation creation, unique confirmation reference, downloadable reservation and private lookup with matching email.
- Staff portal: overview of room inventory, tonight's occupancy, today's arrivals and recorded payments; create/edit room listings, capacity, price, type, beds, en-suite, amenities, HTTPS photo and availability.
- Reservation search, statuses, check-in/checkout and cancellation, mark payment/refund recorded at lodge, CSV export. Payment status only records offline transactions; it never collects or moves money.
- Assistant: guided room and policy questions work without an external model. Optional Cloudflare Workers AI integration uses public room information, with a guided fallback when the model is disabled, unavailable or rate-limited. It cannot book, charge or access private reservation records.
- Mobile responsive interface with original vector artwork; replace room illustrations with real property photos.
- Supabase SQL schema with database exclusion constraint for competing bookings, transaction-locked booking, unique idempotency key, server-priced totals, date bounds, RLS, explicit grants and restricted RPCs.
- Production staff sessions verified by Supabase Auth and a server-side staff allow-list. No secret key in browser code.
- Worker rate limiting for guest reservations, lookup, assistant and staff login; security headers on static assets. The deployment guide explains the hosting setup.

## Source layout

```
frontend/                 React, Vite, Lucide, Motion, source and built demo
src/main.py               FastAPI endpoints, production Supabase adapter
src/local.py              Local static-assets serving
supabase/schema.sql       PostgreSQL schema, constraints, grants and RPC functions
tests/test_api.py         API / demo behavior tests
tests/browser_flow.py     Playwright guest and staff full-flow test
frontend/test-sql.mjs     PostgreSQL WASM schema tests
wrangler.jsonc            Cloudflare Python Worker + asset + AI + limiter config
pyproject.toml/uv.lock    Python build and dependency locks
.github/workflows/ci.yml  Tests for a new GitHub repository; no automatic deployment
```

## Production setup (new Supabase project)

Use a separate new Supabase project. Never run the schema against an existing unrelated live database. Create a new project and run `supabase/schema.sql` once in SQL Editor. It starts a transaction and creates only the new lodge tables. Enable the Data API (public schema); schema explicitly grants access to `service_role` and denies direct browser roles. RLS is enabled on every table. No role policies allow direct client table access by design. The FastAPI server is the only data-access entry point.

In Supabase Authentication > Users, create staff users with verified email addresses and strong unique passwords. Disable public signups if not needed. For each authorized staff user, execute in the SQL Editor, replacing the email with their real confirmed email:

```sql
insert into public.lodge_admins(user_id)
select id from auth.users where email = 'staff@example.com'
on conflict do nothing;
```

Confirm the expected row was added. To revoke a staff member, remove only their matching UUID from the allow-list and revoke their sessions. Require admin access on the server for every staff action.

Project settings supply the Supabase URL, publishable key (or legacy anon key), and server secret key (or legacy service_role JWT). Do not paste secret keys in chat, commit them to Git, put them in public frontend variables, or place them in `wrangler.jsonc`.

## Build and deploy on Cloudflare

Prerequisites: Node.js 24, Python 3.12+ and uv, Cloudflare account, Supabase new project. A first-time pywrangler sync may download Python 3.14 and the Worker-compatible Pyodide runtime.

From the repo root:

```bash
npm ci
npm ci --prefix frontend
npm run build
uv sync --group local
uv run pywrangler sync
uv run pywrangler deploy --dry-run
```

The dry run builds the Python Worker and uploads nothing. Before production deployment, authenticate Wrangler with your Cloudflare account using `npx wrangler login`. Choose the intended account and verify the plan and quotas; this project doesn't modify an existing Worker.

Set the following using **Cloudflare Worker secrets** (or Wrangler secret commands):

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
npx wrangler secret put SUPABASE_SERVER_KEY
```

If the first secret command needs to create the Worker, review the exact name/account and proceed only for this project's new Worker. Alternatively configure secrets in the Worker dashboard. Never set LODGE_MODE=demo in Cloudflare. Then publish the code and static files:

```bash
uv run pywrangler deploy
```

Set LODGE_NAME in wrangler.jsonc to the real property name. Check-in 2 PM, check-out 10 AM, USD rates, pay-at-lodge policy and Zimbabwe (UTC+02:00) are starter defaults. Change them to the property's actual policy in src/main.py and matching display text before launch. Use staff interface to add actual room inventory and prices after authentication.

### AI setup

The Cloudflare AI binding is built in. `AI_MODEL` points to the currently documented IBM Granite 4.0 H Micro model; it is a low-cost text-generation model. Set `ENABLE_AI` to `"true"` only when you have checked your account's free allowance and approved inference usage. Cloudflare Workers AI has a daily free allocation on the Free plan; paid plans can incur usage charges above that limit. Guided mode is the default to avoid surprises. The AI receives limited public catalog facts and the guest's question (common email/phone patterns redacted); guests must not share private data. For launch, test the live model and verify that availability and payment claims are correct. No live AI requests were made during development.

### Acceptance before public release

- Verify the HTTPS Worker URL, staff sign-in, real Supabase connectivity and the live AI response if enabled.
- Create a test room, reserve it twice concurrently with different requests, check first success/second conflict; verify adjacent dates can be reserved, cancellation releases room. Confirm admin-only access and direct anon denial.
- Confirm Supabase backups/restore, retention and privacy policies, actual lodge contact details, policies and room photos. Delete staging test records before opening to guests.
- Enable stronger bot protection (e.g. verified email, Cloudflare Turnstile) before accepting unrestricted public bookings. Rate limiting alone isn't a global bot defense. Restrict staff accounts, configure appropriate token lifetime, and add monitoring.
- Validate Cloudflare and Supabase usage/cost quotas. Free-tier eligibility depends on account and workload.
- Payment processing, email/SMS confirmations, self-service cancellations, housekeeping assignments, multi-property tenancy, external OTA channel sync and downloadable PDF invoices are not included. This is a single-lodge MVP for pay-at-lodge operations, not an audited enterprise PMS.

## Tests and evidence

- Python API tests: 7 passed, including photo upload validation and gallery.
- PGlite (actual PostgreSQL compiled to WASM) schema checks: service-role privileges and anon denial, overlap rejection, idempotency, adjacent stays, server prices, cancellation release, invalid transitions all passed.
- React optimized production build passed.
- Desktop and mobile Chromium guest/staff workflows passed with demo data: availability → booking → lookup, guided assistant, staff login → add room → mark paid → guest listing updates. No JavaScript errors or horizontal overflow.
- Python Worker package synchronization and Wrangler deployment dry run passed. No public hosting or live AI verification was performed. Live staging checks should be repeated for your own deployment.
- Test with `python -m unittest discover -s tests -p test_api.py -v` and `node frontend/test-sql.mjs` after dependencies are installed. The browser script is standalone and expects a local server with demo mode, Playwright and Chromium. Set LODGE_TEST_URL and CHROMIUM_PATH to match your environment.

## Open-source components

React (https://github.com/facebook/react), Vite (https://github.com/vitejs/vite), Lucide (https://github.com/lucide-icons/lucide), Motion (https://github.com/motiondivision/motion), FastAPI (https://github.com/fastapi/fastapi), PGlite (https://github.com/electric-sql/pglite). Dependencies are pinned in lockfiles; respect their licenses when distributing. Original application code and vector artwork were created for IKM Software.

Platform references: [Python Worker and FastAPI](https://developers.cloudflare.com/workers/languages/python/packages/fastapi/), [Workers static assets](https://developers.cloudflare.com/workers/static-assets/binding/), [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api), [Granite model](https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/), [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## Render + Cloudflare staging
For the recommended three-service setup, see [DEPLOY_ACCOUNTS.md](DEPLOY_ACCOUNTS.md). The original native Python Worker remains an alternative.


## Customer workspace (v1.3)
Open the guest site's **Guest account** navigation or `/#customer`. Guests can register with email and password, access their private upcoming/history dashboard, reserve using their verified email, link an existing booking by its reference and matching verified email, download booking summaries, cancel their own upcoming unpaid confirmed reservations, and change/reset passwords. Staff permissions remain separate. Anonymous bookings remain supported and are not automatically claimed by email.

### Supabase upgrade and email delivery
- Existing projects: apply `supabase/upgrade_v1_3_customer.sql` after the v1.2 schema upgrade. New projects: run `supabase/schema.sql` then `supabase/upgrade_v1_3_customer.sql`. Do not rerun the base schema on a populated database.
- In Supabase **Authentication → URL Configuration**, set Site URL to the deployed HTTPS frontend and add two exact Redirect URLs: `https://ikm-lodge-staging.onrender.com/?auth=confirmed` and `https://ikm-lodge-staging.onrender.com/?auth=recovery` (replace the origin for production). The API uses `LODGE_SITE_URL` as the trusted frontend origin, defaulting to the staging URL.
- Keep email confirmation enabled. Configure your own trusted SMTP service under **Authentication → Emails → SMTP Settings** before accepting public signups; Supabase's built-in mail service is limited to project-team email addresses and low rate limits. Enable appropriate Auth abuse protection and never expose the server/service key.
- The customer refresh token is a host-only HttpOnly, Secure, SameSite=Strict cookie. Access tokens stay in memory. Auth ownership is obtained from Supabase Auth's verified user ID and email; the service-role backend enforces ownership and database RPCs restrict claims and cancellations. Direct anon/authenticated table and RPC access remains revoked. Cloudflare gateway forwards only the named customer session cookie on customer API paths.
- Local demo signup creates temporary in-memory verified users (no email is sent); production uses Supabase email verification. Run `tests/customer_flow.py` against local demo for browser regression and `python -m unittest discover -s tests -p test_api.py` for access control checks.

### v1.4 Google sign-in and SMTP setup
Google sign-in uses Supabase Auth's authorization-code + SHA-256 PKCE flow. The React page sends the one-time code to Python; the short-lived verifier and customer refresh token are HttpOnly cookies. Only verified email identities can enter the same private workspace; staff authorization is unchanged.
1. Create an IKM Lodge **Web application** OAuth client in [Google Auth Platform](https://console.cloud.google.com/auth/clients). Set the app audience to External, configure branding/test users as appropriate, use the staging site origin `https://ikm-lodge-staging.onrender.com`, and add the authorized redirect URI `https://ufizlldiqhfdmkcfscrf.supabase.co/auth/v1/callback`. Use only openid, email and profile scopes. Do not reuse credentials from another app.
2. In [Supabase Sign In / Providers](https://supabase.com/dashboard/project/ufizlldiqhfdmkcfscrf/auth/providers), enable Google and enter the OAuth client ID and secret privately. Keep account email verification enabled; no client secret in this repository.
3. In [URL Configuration](https://supabase.com/dashboard/project/ufizlldiqhfdmkcfscrf/auth/url-configuration), add `https://ikm-lodge-staging.onrender.com/?auth=google` alongside the existing confirmation and recovery URLs. Use the exact origin matching LODGE_SITE_URL when changing hosts. Verify a real test login, returning to the workspace and refreshing/signing out.
4. [Custom SMTP](https://supabase.com/dashboard/project/ufizlldiqhfdmkcfscrf/auth/smtp) is independent of Google sign-in. Configure an authenticated sender and transactional SMTP relay, disable click rewrites for auth links, and verify new non-team email confirmation and password reset. The guest page indicates Google configuration is pending if the provider is disabled.
Phone contact is not proof of ownership: no SMS verification or paid service is enabled. Use verified Google/email accounts for the free staging pilot. Firebase Phone Auth requires billing enabled and is priced per SMS; do not enable it without confirming a cost ceiling and device/network tests.

## Unbranded Android operations pilot
The separate `mobile/` project adds offline-first reception/owner workflows, provisional payments, stock, commercial invoices and a test-only fiscal preparation workflow. It does not replace the guest website. See [the Android pilot setup and limitations](mobile/README.md). No fiscal tax invoice can be emitted before the outstanding test and approval requirements are met.
