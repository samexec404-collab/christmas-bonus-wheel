# Christmas Bonus Wheel — Netlify deployment package

This version uses Netlify Functions for the backend and Supabase Postgres for persistent storage. It is **not deployed yet**. Complete every setup step and test before sharing it.

## 1. Create the database
1. Open https://supabase.com/ and create a project.
2. In the Supabase dashboard, open SQL Editor, create a query, paste all of `supabase-schema.sql`, and run it.
3. In Project Settings / API (or Connect), copy the project URL and the `service_role` secret key. Never put the service-role key in public files or a Git repository.

## 2. Put the project in GitHub (needed for Functions)
1. Create a new private repository at https://github.com/new.
2. Upload the files and folders from this project, keeping this structure:
   - `netlify.toml`
   - `package.json`
   - `public/` (all its files)
   - `netlify/functions/api.mjs`
   - `supabase-schema.sql`
3. Do not upload secrets or any `.env` file.

If the mobile GitHub interface makes uploading folders difficult, tell the assistant what screen you see and proceed one step at a time.

## 3. Connect to Netlify
1. Open https://app.netlify.com/start and choose GitHub.
2. Authorize Netlify and select your private repository.
3. Build command: `npm run build`
4. Publish directory: `public`
5. Deploy the site.

## 4. Add environment variables in Netlify
Open your site > Site configuration / Project configuration > Environment variables. Add:
- `SUPABASE_URL` = your Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY` = your Supabase service-role secret key
- `ADMIN_USERNAME` = a private admin username
- `ADMIN_PASSWORD` = a unique strong password
- `SESSION_SECRET` = a long random secret (at least 32 random characters)

Save and trigger a new deploy after setting these values.

## 5. Open and test
- Customer page: your Netlify site URL.
- Admin page: your Netlify site URL + `/admin.html`.
- Confirm the admin login works; change one tier's test prizes and save; submit a test claim; verify it appears in the dashboard; approve only after independently verifying a qualifying deposit.

## Important before public use
- The customer-entered deposit amount is NOT verified against a casino or payment provider. Staff must verify it independently; do not credit a reward solely because a user entered an amount.
- This starter uses server-side signed admin tokens, but production use still needs rate limiting, audit logs, anti-abuse controls, tested backup/restore, age and jurisdiction eligibility, responsible-gambling controls, legal review, and a privacy policy.
- Netlify/Supabase plan limits and costs may apply. Check both dashboards before launch.
- Test wheel alignment, mobile layout, expiry handling, concurrent claims, and restore procedures before real promotions.
