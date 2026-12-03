# Dev — Portfolio ✦

**Live:** https://dev91-portfolio.vercel.app

A colorful, playful, neo-brutalist portfolio built with **Next.js 15**, **React 19** and plain CSS.

## Run it

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Build for production

```bash
npm run build
npm start
```

## Where to edit content

Almost everything lives in one place: **`app/page.tsx`**

| What | Where |
| --- | --- |
| Name, headline, tagline | Hero section in `app/page.tsx` |
| Email / Instagram | `EMAIL` and `INSTAGRAM` constants at the top |
| Projects | `#work` section |
| Skills | `skills` array at the top |
| Colors / fonts / spacing | `app/globals.css` (`:root` variables) |
| SEO title & description | `app/layout.tsx` |

## Unique touches

- **Binary Lab** — upload a photo and watch it turn into a 0/1 portrait, then download it as PNG or TXT. Runs 100% in the browser.
- **Command palette** — press `⌘K` / `Ctrl+K` anywhere to jump around, copy the email, or switch vibes.
- **3 vibes** — Cream (default), Night and Neon. Pick from the floating dots, saved in `localStorage`.
- **Custom cursor** — lagging ring + dot that grows over links and buttons (desktop only).
- **3D tilt cards** — project cards tilt towards the pointer.
- **Scroll progress bar** — the gradient line at the very top.
- **Rotating hero line** — typewriter effect under the intro.
- **Live local clock** — in the footer.
- **Easter egg** — try the Konami code: `↑ ↑ ↓ ↓ ← → ← → B A`.

## Structure

```
app/
  layout.tsx      → fonts, metadata, HTML shell, theme bootstrap
  page.tsx        → all sections & content
  globals.css     → full design system + unique layer
  icon.svg        → favicon
components/
  Reveal.tsx       → scroll-in animation wrapper
  CopyEmail.tsx    → copy-to-clipboard button
  MobileNav.tsx    → mobile menu
  Extras.tsx       → cursor, ⌘K palette, vibes, toast, confetti
  BinaryLab.tsx    → photo → binary 0/1 portrait + PNG/TXT download
  RotatingWord.tsx → typewriter word in the hero
  TiltCard.tsx     → 3D pointer tilt wrapper
  LiveClock.tsx    → live local time in the footer
```

## Deploy

The easiest option is [Vercel](https://vercel.com/new) — push this folder to GitHub and import it.

After deploying, set `NEXT_PUBLIC_SITE_URL` to your live URL (e.g. `https://dev.vercel.app`) so the social preview image (`public/og.png`) uses the correct absolute link.

## Social preview

`public/og.png` is the 1200×630 preview shown when the site is shared on WhatsApp, Instagram, X, etc.
