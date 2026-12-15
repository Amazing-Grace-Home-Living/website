# Property office

Staff property management for Amazing Grace Home Living. Sheila Garcia and the other people on the allow list use `/manage/`. Everyone else gets the public vacancy board at `/vacancies/`, which lists only listings marked **published**.

The hand-edited rooms page stays the primary rental page. Publishing a listing in the property office does not rewrite that page, and it does not post to Facebook or Zillow.

New code in this feature is under the repository MIT license.

## Architecture

The site build is still static (`npm run build` writes `dist/`). Vercel also deploys `api/pms/[[...path]].js` as one Node serverless function. The browser never holds the database URL or OAuth secrets.

| Piece | Choice |
| --- | --- |
| Staff UI | `/manage/` static page, phone layout, no framework |
| Public board | `/vacancies/` shows published listings and posts an inquiry into the inbox |
| API | Vercel Serverless Function, same handler locally via `npm run pms:dev` |
| Database | `DATABASE_URL` for Neon, Vercel Postgres, or Supabase. One `pms_records` table (`pms/schema.sql`). |
| Local data | `.data/pms.json` when `DATABASE_URL` is empty and the process is not on Vercel |
| Tests | In-memory store. External APIs and Qwen are mocked |
| Sign-in | Google OAuth, then an allow list. A local passphrase exists only for loopback dev |

Firebase stays the manual hosting fallback. It is not the property-office database. Firestore rules are a separate privileged deploy, and the live site is the Vercel static build. Tenant records stay on the server.

On Vercel, a missing `DATABASE_URL` does not write to the ephemeral disk. The static site still builds. The portal reports that the database is not connected.

The optional Cloud Run image serves `dist/` only. It does not run `/api/pms`. Use Vercel for the portal.

`npm run pms:dev` listens on `127.0.0.1` only. It will not serve `.env`, `bridge.mjs`, or the audio library from source.

## What works without partner approval

- Properties, units, photos by URL, listings (draft / published / rented)
- Applicants, residents, lease dates, charges, and recorded payments
- Maintenance requests
- One inbox for the vacancy board, Gmail, and Messenger
- Dashboard counts for vacancies, overdue rent, and open requests
- Marketplace helper: title, price, description, photo URLs, copy buttons, and a link to Facebook's rental form
- Tracking of whether a listing was marked posted on Marketplace or Zillow
- Meta home-listing catalog CSV and a HotPads / Zillow Group rental XML file, as downloads
- Qwen drafts for descriptions, replies, application summaries, maintenance triage, and portfolio questions
- Audit log and AI draft log
- Sample data for local practice. Those people are fictional and are not published. Remove them with **Remove sample data**

Nothing is emailed, posted, or published by Qwen. A person clicks Send or Save.

## What needs credentials or approval

| Integration | Needs | If it is missing |
| --- | --- | --- |
| Google sign-in | OAuth client | Local sign-in can be used on `npm run pms:dev` only |
| Gmail | Same OAuth client, Gmail API enabled, staff clicks Connect | Inbox still keeps site and Messenger threads. Send stores a site reply instead of emailing it |
| Google Drive | Drive API enabled, staff clicks Connect, then Create property folders | File links still save in the portal |
| Messenger | Meta app, Page token, verify token, public webhook | Sample thread stays in the inbox. Send is refused |
| Marketplace posting | No open API | Helper and tracking only. Do not add a scraped poster |
| Meta catalog ingest | Partner commerce / home-listing catalog | CSV download only |
| Zillow posting | No open API for small landlords | Pack plus XML download. Feed ingest needs Zillow's approval |
| Qwen | Reachable OpenAI-compatible server | Portal works. Draft buttons explain that Qwen is down |
| Database | `DATABASE_URL` in production | Local file store, or a clear "not connected" state on Vercel |

## Environment variables

See `.env.example`.

| Variable | Purpose |
| --- | --- |
| `PMS_SESSION_SECRET` | Signs the staff session cookie. Required in production |
| `PMS_STAFF_EMAILS` | Comma-separated allow list. Google accounts not on this list are rejected |
| `GOOGLE_CLIENT_ID` | OAuth web client |
| `GOOGLE_CLIENT_SECRET` | OAuth web client secret |
| `PMS_PUBLIC_ORIGIN` | `https://www.amazinggracehl.org` in production so redirects and feed URLs stay canonical |
| `DATABASE_URL` | Pooled Postgres URL (Neon, Vercel Postgres, or Supabase). `POSTGRES_URL` is also read |
| `PMS_ALLOW_DEV_LOGIN` | `1` enables email-and-passphrase sign-in. Ignored when `VERCEL_ENV=production` |
| `PMS_DEV_LOGIN_SECRET` | Passphrase for that local sign-in |
| `QWEN_BASE_URL` | OpenAI-compatible base. Default `http://127.0.0.1:1234/v1` |
| `QWEN_MODEL` | Model id. Default `qwen` |
| `QWEN_API_KEY` | Optional bearer token for a hosted Qwen endpoint |
| `META_PAGE_ACCESS_TOKEN` | Page token used only after a person clicks Send |
| `META_APP_SECRET` | Verifies `X-Hub-Signature-256` on the webhook |
| `META_VERIFY_TOKEN` | String you choose for the webhook challenge |
| `META_PAGE_ID` | Shown as connection status. Send uses the Page token against `me/messages` |
| `GMAIL_INQUIRY_QUERY` | Optional Gmail search. Default looks back 60 days for room, rental, inquiry, available, or rent |
| `PMS_SEED_REMOTE` | Set to `1` only to load sample rows into an empty remote database |

`npm run pms:dev` sets local defaults for the session secret, allow list (`sheila@example.com`), dev passphrase (`local-demo`), and Qwen URL when those variables are empty. Replace the allow list with real Google accounts before sharing the portal. Do not put those defaults in the Vercel production environment.

Sample data is loaded only into the local file store. It is not loaded into Postgres unless `PMS_SEED_REMOTE=1` and the database has no properties. `npm run pms:seed` refuses `VERCEL_ENV=production` unless that flag is set.

## Google Cloud

1. Create an OAuth **Web application** client in the Amazing Grace Google Cloud project.
2. Enable the **Gmail API** and **Google Drive API**.
3. Add the three redirect URIs from `.env.example`, plus `http://127.0.0.1:4181/api/pms/auth/google/callback` and the matching Gmail and Drive callback paths if you want to connect from the local server.
4. Put the client id and secret in Vercel, not in git.
5. Set `PMS_STAFF_EMAILS` to the Google accounts that may enter `/manage/`.
6. Staff sign in with Google. A separate **Connect Gmail** and **Connect Drive** step asks for send/read and `drive.file` access. Drive only sees files this app creates.
7. Gmail sync and send run when a person clicks Sync or Send. Drive folders are `Amazing Grace Home Living PMS / {property} / Leases | Applications | Photos`.

The connected refresh token is stored in the database, not in the browser. Settings shows the connected email and never the token.

## Messenger

1. Create a Meta app, add Messenger, and connect the business Facebook Page.
2. Create a Page access token and set `META_PAGE_ACCESS_TOKEN`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, and `META_PAGE_ID`.
3. Set the callback URL to `https://www.amazinggracehl.org/api/pms/webhooks/messenger` and subscribe the Page to `messages`.
4. Inbound messages become inbox threads. Replies are sent only from the Send button, using the Page token and `messaging_type: RESPONSE`.

Unsigned webhook posts are rejected. If the app secret or verify token is missing, the webhook answers that Messenger is not configured.

## Marketplace and Zillow

Meta does not offer an open API for creating Marketplace listings. The listing page builds a pack and links to `https://www.facebook.com/marketplace/create/rental`. Staff copy the fields, post them themselves, and record the status and URL.

The catalog download is Meta's home listing catalog CSV (`home_listing_id`, address parts, `for_rent`, `for_rent_by_owner`, price, image, and description). Loading that file into Marketplace requires a Meta partner catalog. The file does not post ads by itself. Field reference: Meta's real-estate catalog for the Marketing API.

Zillow does not offer an open listing API for small landlords. The pack is meant to be pasted into [Zillow Rental Manager](https://www.zillow.com/rental-manager/). The XML download follows the HotPads / Zillow Group rental feed, version 2.1. Submitting a feed URL requires Zillow to approve the account. This project does not send the file anywhere.

## Qwen

The client calls `POST {QWEN_BASE_URL}/chat/completions` with `QWEN_MODEL`. That matches LM Studio's local server and any hosted Qwen endpoint that speaks the same API.

- Local: install LM Studio, load a Qwen model, start the server on port 1234, leave the default base URL.
- Production: set `QWEN_BASE_URL` to an HTTPS endpoint the Vercel function can reach, and set `QWEN_API_KEY` when that host requires one. `127.0.0.1` on Vercel is the function instance, not a laptop.

Portfolio questions send property, listing, lease, payment, and maintenance facts to that endpoint. They do not send OAuth tokens. Say so on the Ask form. If the request fails, the rest of the portal still works.

Drafts are stored in the AI log with the staff email, kind, and text. A person marks a draft accepted or discarded.

## Security

- Every staff route checks the signed cookie and the allow list.
- Changes require `content-type: application/json` and the `x-pms-request: 1` header.
- The session cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` on Vercel.
- Public responses contain published listing fields only. Notes, residents, payments, and tokens are not included.
- Inquiry posts are JSON, require a confirmation checkbox, use a honeypot, and are limited per address.
- Drive downloads allow public HTTPS URLs only. Private and link-local addresses are rejected, and redirects are not followed.
- Webhook bodies are checked with the app secret before they are stored.
- `/manage/` sends `noindex` and is not in the sitemap. The origin `robots.txt` stays an allow-all file because the site's deployment checks and Cloudflare sitemap behavior depend on that.
- Do not commit `.env` or `.data/`.

## Local check

```bash
npm ci
npm test
npm run build
npm run pms:dev
```

Open `http://127.0.0.1:4181/manage/` and sign in with the allow-listed email and the local passphrase. The vacancy board is `http://127.0.0.1:4181/vacancies/`.
