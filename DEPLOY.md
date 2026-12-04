# Deploy — Dev Portfolio

Local remediation is complete. Nothing has been committed, pushed or deployed without explicit approval.

## 1. Before deploying

- Copy `.env.example` to `.env.local` for local runs. `.env.local` is git-ignored.
- Never put the real Gemini key in `.env.example`, source code, a commit, a screenshot or chat.
- The browser never receives the key. Only the server routes read `GEMINI_API_KEY`.

## 2. Environment variables

Set these in Vercel → Project → Settings → Environment Variables (Production and Preview).

| Name | Required | Value / purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Yes | `https://your-project.vercel.app` |
| `GEMINI_API_KEY` | Yes (for `/ai`) | Server-only Google Gemini key |
| `AI_QUOTA_SECRET` | Yes | Long random string (32+ chars) used to sign the visitor cookie |
| `GEMINI_MODEL` | Recommended | `gemini-3.1-flash-lite` (verified fast) |
| `GEMINI_FALLBACK_MODEL` | Optional | `gemini-3.5-flash` for higher-quality fallback |
| `GEMINI_BASE_URL` | Optional | `https://generativelanguage.googleapis.com` |
| `AI_MAX_OUTPUT_TOKENS` | Optional | `1200` |
| `AI_VISITOR_DAILY_LIMIT` | Optional | `5` |
| `AI_IP_DAILY_LIMIT` | Optional | `20` |
| `AI_GLOBAL_DAILY_LIMIT` | Optional | `500` (deployment-wide spending cap) |
| `AI_QUOTA_TIMEZONE` | Optional | `Asia/Kolkata` (quota resets at local midnight) |
| `QUOTA_STORE` | Optional | `auto`, `redis`, `file` or `memory` |
| `UPSTASH_REDIS_REST_URL` | Recommended on Vercel | Atomic multi-instance quota/rate-limit store |
| `UPSTASH_REDIS_REST_TOKEN` | Recommended on Vercel | Upstash token |
| `UPLOAD_STORAGE` | Optional | `auto`, `local`, `catbox` or `disabled` |

### Important quota-store limitation

On Vercel, `QUOTA_STORE=auto` without Upstash falls back to an in-memory store.
That is per serverless instance, so concurrent instances can each allow 5 questions.
For reliable production enforcement, configure Upstash Redis (or another shared
store) and set `QUOTA_STORE=redis`.

## 3. Deploy with Vercel

```bash
cd /root/dev-portfolio
npx vercel login
npx vercel --prod
```

Or import the GitHub repository in the Vercel dashboard and set the variables above
before the first production deploy.

## 4. Post-deploy smoke test

1. Open `/ai`. The status pill should say `Gemini ready · gemini-3.1-flash-lite`.
2. Ask a portfolio question. The answer should stream and `Questions remaining` should drop from `5/5` to `4/5`.
3. Refresh the page and open a second tab. The counter must stay at `4/5`.
4. Submit questions until `Daily limit reached: 0/5`. The sixth question must show:
   `You have used all 5 free questions for today. Come back tomorrow to continue chatting!`
5. Ask an unrelated question (for example, a celebrity or politics question). It should redirect to the portfolio.
6. Confirm `GEMINI_API_KEY` does not appear in the page source, JS bundles or server logs.
7. Check `/api/ai/status` returns `configured: true` and a quota object.
8. Check `/qr`: the public-photo consent checkbox must be required before upload.
9. Check `/api-lab` with `http://127.0.0.1` and `http://169.254.169.254`; both must be blocked.
10. Check mobile width 375 px: no horizontal page overflow, composer and quota visible.

## 5. Privacy and retention notes

- QR photos are uploaded to Catbox (public, third-party) unless `UPLOAD_STORAGE=disabled`.
- Catbox has no self-service delete API. The UI requires consent and gives a removal contact.
- The anonymous visitor cookie can be deleted or bypassed with a private window. The per-IP
  daily limit is the secondary safeguard; there is no device fingerprinting.
- Chat history stays in browser `localStorage`. The quota is server-side and is not reset by
  refreshing, opening another tab or clearing the chat.

## 6. Checklist

- [x] TypeScript passes (`npx tsc --noEmit`)
- [x] Unit/regression tests pass (`npm run test:unit`)
- [x] Production build passes (`npm run build`)
- [x] Live Gemini streaming, quota exhaustion, refund and concurrency verified locally
- [x] SSRF matrix, upload validation, security headers and key-leak scan verified
- [x] Desktop/mobile assistant UI and exhausted state verified in a headless browser
- [ ] `GEMINI_API_KEY` and `AI_QUOTA_SECRET` set in Vercel
- [ ] Upstash Redis configured for multi-instance quota enforcement
- [ ] Commit, push and production deploy approved by the owner
- [ ] Post-deploy smoke test completed on the live URL
