# Dev — Portfolio + Technology Ecosystem ✦

**Live:** https://dev91-portfolio.vercel.app  
**Ecosystem:** https://dev91-portfolio.vercel.app/ecosystem

A neo-brutalist portfolio for Dev, plus a local-first developer workshop built with
**Next.js 15**, **React 19**, **TypeScript** and plain CSS. The original portfolio,
QR photo studio and share pages are preserved; the ecosystem lives beside them.

## Run it

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the portfolio and
[http://localhost:3000/ecosystem](http://localhost:3000/ecosystem) for the workshop.

## Build for production

```bash
npm run build
npm start
```

## Routes

| Route | What it does |
| --- | --- |
| `/` | Portfolio: hero, work, Binary Lab, skills, contact |
| `/ecosystem` | Module launcher with search, stats and honest status labels |
| `/tools` | 20 browser utilities: JSON, Base64, JWT, hashes, regex, diff, colours and more |
| `/studio` | Photo → binary/ASCII art, text ↔ binary, matrix rain, PNG/SVG/TXT export |
| `/playground` | Sandboxed HTML/CSS/JS editor with live preview and console bridge |
| `/ai` | Portfolio assistant: Gemini-powered guide to Dev, his projects and this website, 20 questions per visitor per day |
| `/universe` | Canvas 2D solar system with parallax, planet details and reduced-motion support |
| `/creative` | Image resize/compress/convert, palette extraction, gradients, shadows, favicons, QR scanner |
| `/api-lab` | REST client with headers, body, timing, response inspection and cURL export |
| `/terminal` | Browser-only command line with history, suggestions and navigation |
| `/knowledge` | Engineering notes with search, categories and related articles |
| `/dashboard` | Command center with verified GitHub data, local usage and environment health |
| `/settings` | Theme, accent, language labels, motion, contrast, sound, PWA and local-data controls |
| `/qr` | QR Photo Studio: upload a photo, generate a QR and share it |
| `/view` | Shared photo viewer used by QR links |
| `/offline` | Offline fallback cached by the service worker |

API routes: `/api/upload`, `/api/ai`, `/api/ai/status`, `/api/proxy`.

## Environment variables

| Name | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Recommended | Absolute site URL for metadata and social previews |
| `GEMINI_API_KEY` | For `/ai` | Server-only Google Gemini key; never exposed to the browser |
| `GEMINI_MODEL` | Optional | Defaults to the verified fast `gemini-3.1-flash-lite` |
| `GEMINI_FALLBACK_MODEL` | Optional | Retry model for transient capacity errors; default `gemini-3.5-flash` |
| `GEMINI_BASE_URL` | Optional | Defaults to `https://generativelanguage.googleapis.com` |
| `AI_MAX_OUTPUT_TOKENS` | Optional | Caps one answer; default 1200 |
| `AI_VISITOR_DAILY_LIMIT` | Optional | Questions per anonymous visitor per day; default 20 |
| `AI_IP_DAILY_LIMIT` | Optional | Secondary per-IP daily safeguard; default 20 |
| `AI_GLOBAL_DAILY_LIMIT` | Optional | Deployment-wide daily spending cap; default 500 |
| `AI_QUOTA_TIMEZONE` | Optional | Quota reset timezone; default `Asia/Kolkata` |
| `AI_QUOTA_SECRET` | Recommended | Long random value used to sign the visitor cookie |
| `QUOTA_STORE` | Optional | `auto`, `redis`, `file` or `memory`; default `auto` |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional | Atomic Redis quota store for multi-instance deployments |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Optional | Vercel KV / Marketplace Upstash alternative, detected automatically |
| `RESEND_API_KEY` | For lead email | Server-only Resend key; project inquiries are emailed to Dev |
| `LEAD_NOTIFY_EMAIL` | Optional | Destination inbox; defaults to the public portfolio email |
| `LEAD_FROM_EMAIL` | Optional | Verified Resend sender |
| `LEAD_WEBHOOK_URL` | Optional | Generic webhook (Zapier/Make) that receives lead JSON |
| `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_TO` | Optional | Meta WhatsApp Cloud API credentials for instant lead alerts |
| `WHATSAPP_TEMPLATE_NAME` / `WHATSAPP_TEMPLATE_LANG` | Optional | Approved template used outside the 24-hour service window; default language `en` |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` | Optional | Gmail SMTP relay so Dev's email reply reaches the visitor |
| `AI_INBOUND_ADDRESS` | Optional | Resend receiving address, e.g. `lead@abc123.resend.app` |
| `RESEND_WEBHOOK_SECRET` | Optional | Svix signing secret (`whsec_...`) for the `email.received` webhook |
| `RESEND_READ_API_KEY` | Optional | Full-access Resend key needed to read received email bodies |
| `AI_INBOUND_ALLOWED_SENDERS` | Optional | Comma-separated senders allowed to trigger the reply relay |
| `SECURITY_ALERTS` | Optional | `on` (default) or `off`; emails Dev when an attack or probe is blocked |
| `SECURITY_ALERT_EMAIL` | Optional | Alert inbox override; defaults to `LEAD_NOTIFY_EMAIL` |
| `INSTAGRAM_ACCESS_TOKEN` / `INSTAGRAM_BUSINESS_ACCOUNT_ID` / `INSTAGRAM_RECIPIENT_ID` | Optional | Meta Instagram Messaging credentials; only works inside an eligible conversation |
| `UPLOAD_STORAGE` | Optional | `auto`, `local`, `catbox` or `disabled`; default `auto` |

The assistant never invents a response. Without `GEMINI_API_KEY`, `/api/ai/status`
reports `configured: false`, the UI explains the missing configuration and the
send button stays disabled. With a key, the backend enforces 20 submitted
questions per anonymous visitor per calendar day. The quota is reserved before
the provider call and refunded when the provider fails before producing content.
Chat history lives in the browser; the quota lives on the server. `/api/ai/status`
reports whether the quota store is shared across instances (`quotaShared`); on
Vercel, configure Upstash or Vercel KV (`UPSTASH_*` or `KV_REST_API_*`) so a cold
start or a different instance cannot hand out a fresh limit.

## Security and privacy

- Security headers and a strict Content-Security-Policy are set in `next.config.ts`.
- The API lab proxy validates protocols, blocks credentials in URLs, resolves DNS
  before every request, rejects private/loopback/link-local ranges, revalidates
  every redirect, and enforces method, header, body, response, timeout and rate limits.
- Uploads are limited to 4 MB and image MIME types. Local development writes to
  `public/uploads/` (git-ignored); production uses Catbox because no paid storage
  service is configured. Catbox is public and has no self-service deletion, so the
  UI requires explicit consent and points removal requests to the contact email.
  Set `UPLOAD_STORAGE=disabled` to turn public photo hosting off.
- No analytics, tracking scripts or invented statistics. Favourites, recents,
  tool usage, AI history and preferences live in `localStorage` only.
- The AI quota and rate limits are enforced on the server. The visitor identity is
  a signed HttpOnly cookie, with a per-IP daily limit as a secondary safeguard.
  The stored IP key is an HMAC, not a reversible hash. Deleting the cookie or
  using a private window creates a new anonymous identity; a shared Redis store
  plus the per-IP limit bounds that, and the limitation is documented instead of
  hidden.
- The playground runs in a sandboxed iframe without same-origin access.
- The service worker caches visited pages for offline reading with bounded caches
  and never caches API responses.

## Honest limitations

- **AI** requires a real provider key. Nothing is simulated without it.
- **GitHub stats** come from the public GitHub API and show an unavailable state on failure or rate limiting.
- **Catbox** is a free third-party host used for production QR photo uploads; availability is outside this project's control.
- **Install/PWA** support depends on the browser. iOS uses Share → Add to Home Screen.
- **Hindi** currently localises navigation labels; long-form content remains in English.
- The **terminal** is a safe simulation, not a real shell.

## Project structure

```
app/
  (eco)/            ecosystem module routes (shared shell)
  ecosystem/        ecosystem landing page + design system
  api/              upload, AI streaming/status, SSRF-guarded proxy
  qr/ view/         preserved QR photo studio + viewer
  layout.tsx        fonts, metadata, PWA icons, global styles
  globals.css       portfolio design system
  state.css         404 / offline / error states
components/
  ecosystem/        navigation, settings context, command palette, PWA
  tools/ studio/ playground/ ai/ universe/ creative/ api-lab/ terminal/
  knowledge/ dashboard/ settings/
  ...               original portfolio components
lib/
  ecosystem.ts      module registry and nav links
  knowledge.ts      article content
  markdown.ts       dependency-free safe Markdown renderer
public/
  sw.js             service worker
  icon-*.png        PWA icons
```

## Deploy

The repository is linked to Vercel (`dev91-portfolio`) and deploys from `main`.
Set `NEXT_PUBLIC_SITE_URL` (and optionally the AI variables) in the Vercel project,
then redeploy. No commit, push or production deploy should be made without explicit
authorization.
