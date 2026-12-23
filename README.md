# Rivero Workspace Surabaya (`riveroworkspace.com`)

Clean, GitHub-ready, directly editable website prototype for **Rivero Workspace Surabaya** — strictly focused on the 5 core business lines:

1. **Workspace, Meeting Rooms, Virtual Office & Private Office**
2. **Ballroom & Mini Ballroom**
3. **Law & Tax Advisory** *(with Kode Etik Advokat compliance notice)*
4. **Ads Creation (Photo & Video Studio)**
5. **Social Media Ads & Promo Hub (`/promo`)** *(core growth engine with UTM-to-WhatsApp attribution & dual tracking)*

Zero build step required — works directly on **GitHub Pages**, **Cloudflare Pages**, and locally.

---

## Features Built In

- **Direct On-Page Editing (`Edit Site`)**:
  - Click **Edit Site** in the header (demo PIN: `2027`, editable in CMS).
  - Click any headline, description, price, capacity, or disclaimer directly on the page to edit inline.
  - Changes auto-save to `localStorage` so you can test immediately.
- **Side-Drawer CMS & Promo Builder**:
  - **Promo Builder**: Create, edit, or delete own offers and sponsored client promo cards, toggle `Show on /promo`, upload image previews (or paste Cloudflare R2 URLs), set countdown expiry dates, and copy ready-to-run Meta/TikTok Ads URLs.
  - **Brand & Phones**: Update only verified SIM numbers you physically control, your clean Google Maps GBP URL, email, socials, and legal disclaimer.
  - **Pillars**: Add/edit/remove Workspace plans, Ballroom venues, Law & Tax services, and Ads Creation portfolio reels (supports R2 MP4/WebM URLs).
  - **Save & GitHub**:
    - **Export `site-data.json`** → replace `data/site-data.json` in GitHub and push.
    - **Direct Commit to GitHub** → optional fine-grained PAT form kept strictly in `sessionStorage` (never stored in repo code).
- **UTM-to-WhatsApp Attribution & Dual Tracking**:
  - Reads `?utm_source=`, `?utm_medium=`, `?utm_campaign=` from both regular URLs and hash URLs (`#/promo/virtual-office?utm_source=ig&utm_campaign=vo_jan27`).
  - Auto-appends short reference codes (e.g., `[Ref: VO-IG-27]`) to pre-filled WhatsApp messages.
  - Fires unified events (`ViewContent`, `Lead`) with a shared `event_id` across GA4, Meta Pixel, TikTok Pixel, and the server-side Cloudflare Pages Function (`/api/track`).

---

## Quick Launch: GitHub + Cloudflare Pages

1. **Push to GitHub**:
   ```bash
   git init
   git add .
   git commit -m "feat: Rivero Workspace Surabaya v2 prototype"
   git branch -M main
   git remote add origin https://github.com/<your-user>/rivero-workspace-surabaya.git
   git push -u origin main
   ```
2. **GitHub Pages (instant preview)**:
   - In GitHub → **Settings → Pages → Source: GitHub Actions**.
   - `.github/workflows/pages.yml` deploys automatically on every push to `main`.
3. **Cloudflare Pages (recommended production host for `riveroworkspace.com`)**:
   - Connect the GitHub repo in **Cloudflare Pages**.
   - Framework preset: **None** (build command empty, output directory `/`).
   - `_redirects` and `_headers` enable clean `/promo/<slug>` URLs and caching.
   - Add **Environment Variable Secrets** under **Settings → Environment Variables**:
     - `META_PIXEL_ID` & `META_CAPI_TOKEN`
     - `TIKTOK_PIXEL_ID` & `TIKTOK_EVENTS_TOKEN`
     - `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`
4. **Supabase**: Run `supabase/schema.sql` inside your Supabase SQL Editor.
5. **Cloudflare R2**: Upload compressed vertical MP4/WebM reels & high-res campaign images, then paste the public R2 URLs in **Edit Site → Pillars / Promo Builder**.

---

## Security & Pre-Launch Ownership Checklist

- Enable **2FA** on Domain Registrar, Cloudflare, GitHub, Google Search Console/Analytics, Meta Business Portfolio, and TikTok Business Center.
- Verify **only SIM cards physically in your hand** are listed in `Brand & Phones`.
- Link **only** your clean **`Rivero Workspace Surabaya`** Google Business Profile URL.
- Check trademark (`Merek`) availability on **PDKI DJKI** (`dgip.go.id`) across relevant service classes.
- Never paste API tokens, CAPI tokens, Supabase `service_role` keys, or GitHub PATs inside source code.
- Replace the demo PIN gate with **Supabase Auth** before giving multi-user staff access in production.
- Keep paid ads compliant with **Kode Etik Advokat Indonesia** (advertise Workspace, Ballroom, Photo/Video Studio, and business/tax promo freely — avoid aggressive discount ads for litigation services).
