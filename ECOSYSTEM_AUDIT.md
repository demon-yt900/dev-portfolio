# Dev — Ecosystem Audit & Build Plan

Date: 2026-12-03
Scope: evolve `dev91-portfolio` into a developer technology ecosystem without replacing the existing portfolio.

## 0. Remediation status (2026-12-04)

This plan is retained as the original build record. The follow-up remediation is complete locally and not yet committed or deployed.

| Finding | Status | Evidence |
| --- | --- | --- |
| AI provider replaced with Google Gemini | Fixed | `lib/gemini.ts`, `app/api/ai/route.ts`, `app/api/ai/status/route.ts` |
| 20 questions per visitor per calendar day, server-enforced | Fixed | `lib/quota.ts`, signed HttpOnly visitor cookie, per-IP and global caps |
| Portfolio-only knowledge base and off-topic redirects | Fixed | `lib/portfolio-knowledge.ts`, deterministic redirect in the route |
| No simulated answers without a key | Fixed | `503 not_configured` before quota consumption; honest UI state |
| Number Base precision/base validation | Fixed | `lib/tool-logic.ts` + regression test |
| XML entity unescaping | Fixed | `lib/tool-logic.ts` + `ToolHub.tsx` |
| Hash label/digest mismatch | Fixed | recompute on algorithm change |
| JSON “1 tab” used a space | Fixed | real tab indent |
| Proxy rate limit / IPv6 transition ranges | Fixed | `lib/ssrf.ts`, shared `lib/rate-limit.ts` |
| Upload missing body returned 500 | Fixed | returns 400 with a clear message |
| CSP too broad | Improved | explicit image hosts and extra isolation headers; inline scripts remain for Next/playground |
| Service worker unbounded cache | Fixed | versioned bounded caches in `public/sw.js` |
| QR privacy and retention disclosure | Fixed | consent gate, public-host warning, removal contact |
| Protocol-relative Markdown links | Fixed | `lib/markdown.ts` |
| API Lab heading order / QR input label | Fixed | `h2`, `aria-label` |

Verification performed: `tsc --noEmit`, production build (30/30 routes), 39 unit/regression tests, live Gemini streaming, quota exhaustion and refund, concurrent quota requests, SSRF matrix, missing-key behaviour, key-leak scan, security headers, and headless mobile layout.

## 1. Existing project inventory

| Area | Current state |
| --- | --- |
| Framework | Next.js 15 App Router, React 19, TypeScript |
| Styling | Plain CSS (`app/globals.css`), CSS Modules for QR/view pages |
| Fonts | Google Fonts: Baloo 2 + Space Grotesk |
| Routes | `/` (portfolio), `/qr` (photo → QR studio), `/view` (shared photo viewer), `/api/upload` |
| Components | Reveal, CopyEmail, MobileNav, Extras, RotatingWord, TiltCard, LiveClock, BinaryLab, QrStudio |
| Binary Lab | Client-side photo → binary portrait. Detail, contrast, threshold, invert, PNG + TXT export. No server upload. |
| QR Studio | Client-side image compression, server upload (`/api/upload`), QR generation + download. Local files in dev; Catbox in production; can be disabled with `UPLOAD_STORAGE=disabled`. |
| Themes | Cream / Night / Neon via `data-vibe` + localStorage. Command palette (⌘K), Konami easter egg, custom cursor. |
| Deployment | GitHub `demon-yt900/dev-portfolio` → Vercel `dev91-portfolio`, auto-deploy connected. Live: https://dev91-portfolio.vercel.app |
| Dependencies | `next`, `react`, `react-dom`, `qrcode`, `@vercel/blob` |
| Gaps | No tools hub, AI lab, playground, 3D universe, API lab, terminal, knowledge hub, dashboard, PWA/offline, advanced binary studio, creative studio, settings, error boundaries, security headers. |
| Risks found | `@vercel/blob` pulls an audited vulnerable Zod chain; no security headers; no global error boundary; no PWA; no server-side rate limiting. |

## 2. Feature gap report

| Specification | Existing | Action |
| --- | --- | --- |
| Portfolio | Strong, complete | Preserve; add ecosystem entry point |
| AI Laboratory | None | Add `/ai` + secure streaming API, provider status, history, modes |
| Advanced Binary Art | Basic image → binary | Add `/studio` with ASCII, text→binary, matrix rain, presets, SVG/TXT/PNG |
| 20+ Developer Tools | None | Add `/tools` with 20 functional local tools |
| Code Playground | None | Add `/playground` sandboxed iframe + editor + console |
| 3D Universe | None | Add `/universe` canvas 3D starfield/solar system with reduced-motion fallback |
| Creative Studio | QR only | Add `/creative` for image resize/compress/convert, palette, gradient, shadow, favicon, SVG, QR scanner |
| API Testing Lab | None | Add `/api-lab` + SSRF-safe server proxy |
| Command Center | None | Add `/dashboard` with real GitHub data, local usage, honest analytics status |
| Terminal | Visual terminal art only | Add `/terminal` interactive safe simulation |
| Knowledge Hub | None | Add `/knowledge` + article routes + search/categories/related |
| Personalization | 3 vibes, command palette | Add settings, theme/accent, reduced motion, high contrast, language, favorites, PWA, shortcuts |
| Security | Basic | Add headers, validation, rate limits, SSRF guard, error boundaries |

## 3. Implementation phases

1. **Foundation** — shared ecosystem shell, design tokens, navigation, footer, audit/plan.
2. **Tools + Studio** — tools hub (20), advanced binary/ASCII/matrix studio.
3. **Interactive** — playground, terminal, API lab + proxy, AI lab + streaming route.
4. **Experience** — 3D universe, creative studio, knowledge hub, dashboard.
5. **Platform** — settings, PWA/offline, security headers, error boundaries, metadata.
6. **Verification** — typecheck, production build, route smoke tests, browser interaction tests, mobile checks, console errors.

## 4. Honesty rules for this build

- AI features require `GEMINI_API_KEY`; without it the UI shows a clear configuration state and never fakes a response. The assistant is limited to 20 questions per visitor per day, enforced on the server.
- GitHub numbers come from the GitHub API. If unavailable, the dashboard says so.
- Visitor analytics are not fabricated. Only local-device counters are shown, clearly labelled.
- API lab blocks localhost/private ranges and reports CORS/network limitations honestly.
- No production deploy or Git commit/push without explicit authorization.
