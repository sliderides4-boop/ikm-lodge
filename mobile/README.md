# Independent hospitality management edition

This is a separate unbranded UI pilot. Android application ID is zw.co.hospitalitymanagement.pilot; the original Lodge Management pilot and its records are not replaced. Default build is fictional demo only: no Echoes Lodge URL, cloud or fiscal credentials. Cloud operation and FDMS test code remain available for a separately provisioned property, after setting the exact dedicated HTTPS API origin as VITE_PROPERTY_ORIGIN at build time, reviewing CSP, migrations, credentials and permissions, and passing two-device recovery acceptance. Do not deploy the generic edition against another property's backend. Tax receipts remain explicitly non-fiscal until approval and validation.

## Hospitality Management Android pilot 0.1.1
Unbranded, separate Android application with a navy, cobalt and slate interface. The original lodge design and guest website are unchanged. No live migration or deployment is required for the offline fictional demo.
## Client workflow
- Owner: room creation and optional publication to guest site; stock catalog, stock receiving, owner reports by cashier and room, fiscal sandbox preparation.
- Receptionist: available-room search, provisional offline walk-in reservation, check in/out and cancel eligible stays, one invoice per unpaid reservation plus optional stock sales, standalone retail invoices, partial/full payment recording, receipt PDFs and stock consumption.
- USD only, inherited from the existing website. No online payment collection. For card, bank or mobile money, record the actual external reference only after receiving payment. Paid booking status reflects fully paid mobile invoices. Old paid bookings are not automatically transformed into ledger invoices.
- Invoice and payment PDFs include unique full identifiers; documents are explicitly non-fiscal and offline acknowledgement is provisional. No QR or simulated success represented as ZIMRA approval. Guest and owner reports use only mobile ledger payments; not tax or profit calculations.
- Demo mode uses fictional data and never calls cloud. Demo records survive restart and are shared on that device between the two demo roles.
## Cloud setup (not yet enabled)
Provision a separate, verified property test environment before configuring this edition. Do not reuse BillPay or SLIDE secrets, databases, fiscal devices, or credentials. Use fictional staging data. Verify ownership and back up existing data. Review and apply `supabase/upgrade_v1_5_mobile.sql` only after the existing v1.3 upgrade. Explicitly provision verified mobile staff accounts using the Supabase SQL editor:
```sql
-- Substitute approved staff UUIDs from this lodge's own Auth project.
insert into public.lodge_mobile_staff(user_id,display_name,role)
values ('<approved-owner-uuid>','Owner','owner'),
       ('<approved-receptionist-uuid>','Reception','cashier');
```
Deploy reviewed FastAPI code to the separately authorized property staging service; if an origin shared-secret is configured, use that property's verified dedicated public gateway. Set `VITE_PROPERTY_ORIGIN` to its exact HTTPS origin before rebuilding; the build generates the matching CSP. The unconfigured APK exposes no staff sign-in. Enable `MOBILE_OPERATIONS_ENABLED=true` only after migrating and provisioning. Keep production/real guest or payment use off until device-level, two-staff and network-interruption tests pass. No additional database or provider has been created. The service URL is pinned at build time, not editable by staff. Supabase service credentials remain on the backend.
The online sign-in obtains a Supabase Auth token plus database role; no credentials or tokens persist. Offline storage is AES-GCM with PBKDF2-SHA256 (600k iterations) keyed by the staff password, random nonce, per-account salt and authenticated namespace, with a 24-hour offline grant. An online login is required to resume synchronization after app restart. Current tokens are held in memory only; sign-out locks data without deleting pending operations. Offline role revocation is not instant; the next cloud request validates current staff membership. Clock manipulation and device compromise are outside this pilot's threat model. Require device lock, approved staff devices, privacy review, managed revocation and stronger secure storage before production.
Each operation has one UUID; the authoritative SQL transaction validates roles, room/stock availability, server-side prices, balance, duplicate identity and atomic stock+invoice changes. The outbox persists before any network request, and a UUID is removed only after the authoritative snapshot is downloaded and persisted. A conflict currently blocks the queue and retains operations for owner reconciliation; implement audited resolution and confirm reception can resume before a live trial. No silent discard, overpayment or automatic conflict override. A pending reservation is never guaranteed available. Offline receipts show provisional amounts, no fiscal claims. Reports group by the recorded device-capture date; server receipt time remains available independently. Pilot caps are explicit: 500 rooms, 1,000 stock, 5,000 bookings/invoices, 10,000 receipts, 20,000 mobile operations; pagination and large-property load testing are needed to expand. This is single-property, not multi-tenant.
## Fiscalization
ZIMRA official onboarding: https://www.zimra.co.zw/news/22-taxmans-corner/2307-compliance-with-the-zimra-fiscalisation-data-management-system-fdms ; test API: https://fdmsapitest.zimra.co.zw/swagger/index.html. Practice preparation queues fully paid invoices for review only. Actual FDMS status read uses a separately enrolled test device and mTLS, fixed sandbox origin; no register/open/submit/close, signing, tax mapping, credit/debit issuance or live mode is enabled. For the Python origin only, an authorized operator may configure `FDMS_TEST_STATUS_ENABLED=true`, `FDMS_TEST_DEVICE_ID`, `FDMS_TEST_MODEL`, `FDMS_TEST_MODEL_VERSION`, and `FDMS_TEST_CERT_FILE` / `FDMS_TEST_KEY_FILE` as private mounted certificate/key paths. All disabled by default. Actual taxpayer tax profiles, receipt signing, server validation, correct taxes/HS mapping, credit/debit notes, fiscal counters and definitive day closure must pass independent sandbox acceptance before any commercial fiscalization. Never reuse another project's device.
## Build/tests
```sh
npm ci --prefix mobile
npm test --prefix mobile
npm run build --prefix mobile
cd mobile
npx playwright install --with-deps chromium
node tests/browser-flow.mjs
npx cap add android
node prepare.mjs
cd android
bash gradlew assembleDebug --no-daemon
```
The workflow creates a separately installable debug-signed test APK, not a Play Store or production release. Android WebView native PDF share, physical device offline/reconnect, two-device sync, crash recovery and actual printer output remain phone acceptance gates. The source changes remain on a feature branch pending approval. CI tests include the existing website and local SQL changes.
