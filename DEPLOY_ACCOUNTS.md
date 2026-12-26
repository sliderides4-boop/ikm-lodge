# Deployment setup

IKM Lodge can run as a single Render Python web service backed by Supabase, with a Cloudflare static React frontend/API gateway. Use the provided render.yaml and wrangler.render.jsonc. The original wrangler.jsonc supports direct Python Workers as an alternative.

1. Set up a separate Supabase project and apply supabase/schema.sql once, only to a blank database, then supabase/upgrade_v1_2.sql. Existing Lodge installations apply only upgrade_v1_2.sql. Create verified staff accounts in Auth and authorize their UUIDs in lodge_admins. Never use the demo credentials in production.
2. Create a Render web service using the free staging configuration. Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVER_KEY in private service environment variables, never in source control or chat. The server key is privileged. The service fails closed until these values are supplied.
3. Verify the Render HTTPS URL and the API. Build the React frontend and set RENDER_ORIGIN in wrangler.render.jsonc to the verified Render origin. Deploy to the intended Cloudflare account after reviewing costs. The origin shared secret can be configured as RENDER_ORIGIN_KEY (Cloudflare) and ORIGIN_SHARED_SECRET (Render). Never store it in source.
4. Keep STAGING_MODE=true with dummy data until authentication, real booking and cancellation flows, access-control tests, bot protection and operational policies are verified.

Free hosting plans may sleep or pause and should not be considered an always-on production service. Guided assistant is enabled without a paid model. Optionally configure native Workers AI after checking usage and approval.

References: https://render.com/docs/blueprint-spec · https://render.com/docs/free · https://supabase.com/docs/guides/api/securing-your-api · https://developers.cloudflare.com/workers/static-assets/binding/
