# Deploy — Dev Portfolio

Project local git repo me commit ho chuka hai (`main` branch). Ab ise live karne ke 2 tarike hain.

---

## Option 1 — GitHub + Vercel dashboard (recommended, permanent)

### Step 1: GitHub pe repo banao

[github.com/new](https://github.com/new) kholo → naam `dev-portfolio` → **Create repository**.

### Step 2: Local repo ko push karo

```bash
cd /root/dev-portfolio
git remote add origin https://github.com/<your-username>/dev-portfolio.git
git push -u origin main
```

> GitHub username apna daalna. Agar password puche to **Personal Access Token** use karo
> (GitHub → Settings → Developer settings → Tokens).

Ya agar `gh` CLI se login karna ho:

```bash
gh auth login
gh repo create dev-portfolio --public --source=. --push
```

### Step 3: Vercel pe import karo

1. [vercel.com/new](https://vercel.com/new) kholo
2. GitHub connect karo → `dev-portfolio` repo select karo
3. Framework: **Next.js** (auto-detect ho jayega)
4. **Deploy** dabao — 1–2 minute me live URL mil jayega

### Step 4: Env variable set karo (important)

Vercel → Project → **Settings → Environment Variables**:

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `https://your-project.vercel.app` |

Phir **Deployments → Redeploy** karo. Isse WhatsApp/Instagram pe share karne wala preview image sahi URL use karega.

---

## Option 2 — Vercel CLI

```bash
cd /root/dev-portfolio
npx vercel login
npx vercel --prod
```

Pehli baar kuch questions puchega:

- Set up and deploy? → **Y**
- Which scope? → apna account
- Link to existing project? → **N**
- Project name? → `dev-portfolio`
- Directory? → `./`
- Override settings? → **N**

Deploy hone ke baad URL milega, phir env var set karke dobara `npx vercel --prod` chala do.

---

## Option 3 — Temporary deployment (bina login)

```bash
cd /root/dev-portfolio
vercel deploy --temporary --yes
```

Ye ek temporary URL deta hai jo aap baad me apne Vercel account me claim kar sakte ho.
Permanent/automatic deploys ke liye Option 1 best hai.

---

## Checklist

- [x] Production build pass (`npm run build`)
- [x] `.gitignore` me `node_modules`, `.next`, `.vercel` shamil
- [x] Git repo initialized + first commit
- [ ] GitHub repo created & pushed
- [ ] Vercel project imported
- [ ] `NEXT_PUBLIC_SITE_URL` set + redeploy

## Custom domain (optional)

Vercel → Project → **Settings → Domains** → apna domain add karo (jaise `dev.dev`),
phir domain registrar me jo DNS records Vercel dega wo add kar do. HTTPS free milta hai.
