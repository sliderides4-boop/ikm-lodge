# Hospitality Management connected pilot 0.2.1

Distinct unbranded Android pilot, not the Echoes Lodge app and not the earlier 0.1.1 generic APK. Package `zw.co.hospitalitymanagement.connectedpilot` installs alongside the earlier account pilot and both original APKs; demo records do not replace prior app records. Same room, stock, reservation, invoice, receipt, owner reporting and test-only fiscal preparation workflows. No brand or logo tied to Echoes Lodge.

See [hospitality-cloud](../hospitality-cloud/README.md) for the new backend architecture, deployment checklist, tested tenancy boundaries and outstanding production gates. Unlike the original Echoes backend, this pilot uses a fresh Cloudflare Workers/D1 project plus Firebase Authentication, never the original Supabase service.

The CI Android build is pinned to the dedicated HTTPS Worker at https://hospitality-management.mobp255.workers.dev. Firebase and D1 are separate from other apps. Accounts are initially disabled until hosted verification and recovery acceptance. Offline fictional Owner and Cashier demo remain available; local tests do not send real email or record actual payments.

The development APK is debug-signed. Preserve the old app and offline records. Production signing, native two-device testing, audited conflict recovery, normalized ledger scale testing and ZIMRA commercial approval remain separate.
