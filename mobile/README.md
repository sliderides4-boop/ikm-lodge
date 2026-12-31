# Hospitality Management account pilot 0.2.0

Distinct unbranded Android pilot, not the Echoes Lodge app and not the earlier 0.1.1 generic APK. Package `zw.co.hospitalitymanagement.accountpilot` installs alongside both; demo records do not replace prior app records. Same room, stock, reservation, invoice, receipt, owner reporting and test-only fiscal preparation workflows. No brand or logo tied to Echoes Lodge.

See [hospitality-cloud](../hospitality-cloud/README.md) for the new backend architecture, deployment checklist, tested tenancy boundaries and outstanding production gates. Unlike the original Echoes backend, this pilot uses a fresh Cloudflare Workers/D1 project plus Firebase Authentication, never the original Supabase service.

Default build: account screens visible, cloud submissions disabled without configured dedicated HTTPS origin. Offline fictional Owner and Cashier demo are available. The live configuration requires a separate authorized Worker and Firebase project. Real authentication and sync have not been deployed or tested with provider credentials. Fictional tests do not send actual email or record actual payments.

The development APK is debug-signed. Preserve the old app and offline records. Production signing, native two-device testing, audited conflict recovery, normalized ledger scale testing and ZIMRA commercial approval remain separate.
