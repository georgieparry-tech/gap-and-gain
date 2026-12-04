# Gap & Gain – Ray White Canberra

Shows a homeowner how the dollar gap between the suburb they own in and the suburb they'd like to buy in has moved, using NEOVAL's D-Index.

Same setup as the Lease Renewal portal:

- `index.html`: the whole page (static).
- `netlify/functions/api.mjs`: handles `/api/*` and calls NEOVAL with the key held on the server. The browser never sends SQL.
- `netlify/edge-functions/auth.js`: password gate in front of everything (page, `/api/*`, the PDF).
- `netlify.toml`: publish `.`, functions in `netlify/functions`, edge functions in `netlify/edge-functions`.

## Netlify setup

1. Add new site → Import an existing project → GitHub → this repo. No build command; publish directory `.`.
2. Site configuration → Environment variables → add `NEOVAL_API_KEY` (mark as secret). The Lease Renewal site's key works.
   Add `SITE_PASSWORD` too (mark as secret). Without it the site stays locked. Changing it signs everyone out. Sign out at `/__logout`.
3. Deploy. The pill in the top bar should say "Live NEOVAL data". `/api/health` returns `{"neoval":true}` when the key is set.

## Settings in `index.html`

Search for `const MARKET=`:

- `districts`, `suburbs`: the geography. Widen to other markets here.
- `links`: the "Next steps" buttons (listings, appraisal, Loan Market, Ray White Now, Performance report). Leave a `url` blank to hide a button; `{suburb}` in a label or URL is replaced with the Buy suburb.

Duty rates and selling-cost assumptions are edited in the page under Agent tools.

## Monthly Performance report

Replace `performance-report.pdf` with the new month's PDF (keep the same file name) and commit. Netlify redeploys automatically.
