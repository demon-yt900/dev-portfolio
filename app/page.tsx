import Reveal from "@/components/Reveal";
import CopyEmail from "@/components/CopyEmail";
import MobileNav from "@/components/MobileNav";
import Extras from "@/components/Extras";
import RotatingWord from "@/components/RotatingWord";
import TiltCard from "@/components/TiltCard";
import LiveClock from "@/components/LiveClock";
import BinaryLab from "@/components/BinaryLab";

const EMAIL = "devdeveloper349@gmail.com";
const INSTAGRAM = "https://instagram.com/_dev.91_";

const marqueeItems = [
  "Web Development",
  "App Development",
  "AI / ML",
  "Telegram Bots",
  "UI That Slaps",
  "Always Dream Bigger",
];

const skills = [
  {
    title: "Languages",
    emoji: "⌨️",
    color: "violet",
    items: ["JavaScript", "Python", "HTML / CSS"],
  },
  {
    title: "Web & Apps",
    emoji: "🌐",
    color: "pink",
    items: ["React", "Next.js", "Node.js", "REST APIs"],
  },
  {
    title: "AI / ML",
    emoji: "🧠",
    color: "lime",
    items: ["LLMs", "Prompt Engineering", "AI Agents", "Model Tuning"],
  },
  {
    title: "Bots & Automation",
    emoji: "🤖",
    color: "sky",
    items: ["Telegram Bots", "Automation", "Integrations", "Deployments"],
  },
];

export default function Home() {
  return (
    <main>
      <Extras email={EMAIL} instagram={INSTAGRAM} />

      {/* ============ NAV ============ */}
      <header className="nav-shell">
        <nav className="nav wrap" aria-label="Main navigation">
          <a href="#top" className="logo">
            dev<span className="logo-dot">.</span>
            <span className="logo-star">✦</span>
          </a>

          <div className="nav-links">
            <a href="#about">About</a>
            <a href="#work">Work</a>
            <a href="#lab">Lab</a>
            <a href="/qr">QR</a>
            <a href="/ecosystem">Ecosystem</a>
            <a href="#skills">Skills</a>
            <a href="#contact">Contact</a>
          </div>

          <a href="#contact" className="nav-cta">
            Let&apos;s talk <span>↗</span>
          </a>

          <MobileNav />
        </nav>
      </header>

      {/* ============ HERO ============ */}
      <section className="hero wrap" id="top">
        <div className="hero-blob hero-blob-1" aria-hidden="true" />
        <div className="hero-blob hero-blob-2" aria-hidden="true" />

        <div className="hero-copy">
          <div className="badge">
            <span className="dot" />
            Available for freelance &amp; collabs
          </div>

          <h1>
            Hi, I&apos;m Dev — I build <mark className="hl-pink">web</mark> &amp;{" "}
            <mark className="hl-lime">apps</mark> that{" "}
            <mark className="hl-sky">dream bigger</mark>.
          </h1>

          <p className="hero-sub">
            Software developer crafting AI-powered products, Telegram bots and
            smooth web experiences. I turn wild ideas into things people can
            actually tap, scroll and use.
          </p>

          <p className="hero-now">
            <span className="hero-now-dot" aria-hidden="true" />
            Currently obsessed with <RotatingWord words={[
              "AI agents",
              "Telegram bots",
              "wild side projects",
              "pixel-perfect UI",
              "shipping fast",
            ]} />
          </p>

          <div className="hero-actions">
            <a href="#work" className="btn btn-primary">
              See my work <span>↓</span>
            </a>
            <a href="#contact" className="btn btn-ghost">
              Got an idea? <span>↗</span>
            </a>
            <a href="/ecosystem" className="btn btn-ghost">
              Enter the ecosystem <span>↗</span>
            </a>
          </div>

          <div className="stats">
            <div className="stat">
              <strong>2+</strong>
              <span>flagship builds</span>
            </div>
            <div className="stat">
              <strong>10+</strong>
              <span>bots deployed</span>
            </div>
            <div className="stat">
              <strong>∞</strong>
              <span>curiosity</span>
            </div>
          </div>
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="terminal">
            <div className="term-bar">
              <span className="t-dot t-red" />
              <span className="t-dot t-yellow" />
              <span className="t-dot t-green" />
              <em>gemi.exe</em>
            </div>
            <div className="term-body">
              <p>
                <b>~</b> booting gemi 2.0…
              </p>
              <p>
                <b>~</b> loading AI brain <span className="loadbar">██████</span>{" "}
                100%
              </p>
              <p>
                <b>~</b> personality: curious ✦
              </p>
              <p className="term-ok">✓ ready to dream bigger</p>
              <p className="term-cursor">
                <b>~</b> <span className="caret" />
              </p>
            </div>
          </div>

          <div className="sticker sticker-ai">
            <span className="sticker-big">AI / ML</span>
            <span className="sticker-small">brain stuff ✦</span>
          </div>

          <div className="mini-card">
            <span className="mini-emoji">🤖</span>
            <div>
              <strong>10+ bots</strong>
              <small>running 24/7</small>
            </div>
          </div>

          <div className="spin-wrap">
            <svg className="spin-badge" viewBox="0 0 130 130">
              <defs>
                <path
                  id="circlePath"
                  d="M 65,65 m -46,0 a 46,46 0 1,1 92,0 a 46,46 0 1,1 -92,0"
                />
              </defs>
              <text>
                <textPath href="#circlePath">
                  OPEN TO WORK ✦ LET&apos;S BUILD ✦
                </textPath>
              </text>
            </svg>
            <span className="spin-center">✦</span>
          </div>

          <div className="sticker sticker-hi">
            <span className="sticker-big">hey! 👋</span>
            <span className="sticker-small">i&apos;m dev</span>
          </div>
        </div>
      </section>

      {/* ============ MARQUEE ============ */}
      <div className="marquee" aria-hidden="true">
        <div className="marquee-track">
          {[...marqueeItems, ...marqueeItems].map((item, i) => (
            <span className="marquee-item" key={i}>
              {item} <em>✦</em>
            </span>
          ))}
        </div>
      </div>

      {/* ============ ASK ME QUESTIONS (HORIZONTAL STRIP) ============ */}
      <section className="ask-strip-wrap wrap" aria-label="Ask me Questions">
        <div className="ask-strip-head">
          <div className="ask-strip-title">
            <span className="ask-strip-dot" aria-hidden="true" />
            <h2>Ask me Questions</h2>
            <span className="ask-strip-badge">BYO AI</span>
          </div>
          <a href="/ai" className="ask-strip-open">
            Open full chat <span>↗</span>
          </a>
        </div>
        <div className="ask-strip-rail" role="list">
          {[
            { label: "Tell me about Dev", q: "Tell me about this developer." },
            { label: "Explain INDFood", q: "Explain the INDFood project." },
            { label: "What is Gemi 2.0?", q: "Tell me about Gemi 2.0." },
            { label: "Skills & Tech Stack", q: "What technologies and skills does Dev use?" },
            { label: "Website Tools Tour", q: "What tools can I use on this website?" },
            { label: "Hire or Collaborate", q: "How can I contact Dev for a project?" },
          ].map((item) => (
            <a
              key={item.label}
              href={`/ai?q=${encodeURIComponent(item.q)}`}
              className="ask-strip-card"
              role="listitem"
            >
              <span className="ask-strip-q">✦</span>
              <span>{item.label}</span>
              <span className="ask-strip-arrow" aria-hidden="true">→</span>
            </a>
          ))}
        </div>
      </section>

      {/* ============ ABOUT ============ */}
      <section className="section wrap" id="about">
        <Reveal>
          <div className="section-head">
            <span className="eyebrow">
              <span className="eyebrow-num">01</span> About me
            </span>
            <h2 className="h2">
              I make ideas <span className="underline-pink">real</span> — one
              build at a time.
            </h2>
          </div>
        </Reveal>

        <div className="about-grid">
          <Reveal>
            <div className="about-text">
              <p>
                I&apos;m <strong>Dev</strong>, a software developer who loves
                turning wild ideas into working products. From AI experiments
                like <strong>Gemi 2.0</strong> to a real food business running
                on <strong>Telegram bots</strong>, I build end-to-end — the
                frontend, the backend and the messy bits in between.
              </p>
              <p>
                My playground is <strong>web, apps and AI/ML</strong>. I care
                about how things feel, not just how they work: fast, friendly
                and a little bit fun. If it makes someone smile while using it,
                I did my job.
              </p>

              <div className="about-tags">
                <span>🚀 builder</span>
                <span>🧠 AI tinkerer</span>
                <span>🤖 bot maker</span>
                <span>☕ fueled by chai</span>
              </div>
            </div>
          </Reveal>

          <Reveal delay={120}>
            <figure className="quote-card">
              <span className="quote-mark">“</span>
              <blockquote>Always dream beyond your means.</blockquote>
              <figcaption>— Dev, probably at 2 AM</figcaption>
              <span className="quote-star">✦</span>
            </figure>
          </Reveal>
        </div>
      </section>

      {/* ============ WORK ============ */}
      <section className="section wrap" id="work">
        <Reveal>
          <div className="section-head">
            <span className="eyebrow">
              <span className="eyebrow-num">02</span> Selected work
            </span>
            <h2 className="h2">
              Things I&apos;ve built <span className="underline-lime">so far</span>.
            </h2>
            <p className="section-sub">
              A couple of projects I&apos;m proud of — with plenty more cooking
              in the background.
            </p>
          </div>
        </Reveal>

        <div className="projects-grid">
          <Reveal>
            <TiltCard>
            <article className="project project-violet">
              <div className="project-visual">
                <div className="visual-stars">✦ ✧ ✦</div>
                <div className="chat">
                  <div className="bubble">hey gemi, what can you do? 👀</div>
                  <div className="bubble me">
                    anything you can dream of — just ask ✦
                  </div>
                  <div className="chat-input">type a message…</div>
                </div>
              </div>

              <div className="project-body">
                <div className="project-top">
                  <h3>Gemi 2.0</h3>
                  <span className="project-year">AI</span>
                </div>
                <p>
                  My personal AI playground — an assistant built to think, talk
                  and help. Focused on prompt design, model behaviour and a
                  clean, friendly chat experience.
                </p>
                <div className="tags">
                  <span>AI / ML</span>
                  <span>LLMs</span>
                  <span>Next.js</span>
                </div>
                <a className="project-link" href="#contact">
                  Ask me about it <span>↗</span>
                </a>
              </div>
            </article>
            </TiltCard>
          </Reveal>

          <Reveal delay={120}>
            <TiltCard>
            <article className="project project-pink">
              <div className="project-visual">
                <div className="visual-stars">✦ ✧ ✦</div>
                <div className="chat food">
                  <div className="bubble me">
                    🍛 2x Biryani + 1x Coke — ₹340
                  </div>
                  <div className="bubble">
                    Order confirmed! 🎉 Delivery in 30 min
                  </div>
                  <div className="chat-input">/menu&nbsp; /order&nbsp; /track</div>
                </div>
              </div>

              <div className="project-body">
                <div className="project-top">
                  <h3>INDFood</h3>
                  <span className="project-year">BOTS</span>
                </div>
                <p>
                  A food business running on autopilot. Custom Telegram bots
                  handle orders, menus and customer support — so the kitchen can
                  focus on the food.
                </p>
                <div className="tags">
                  <span>Telegram API</span>
                  <span>Bots</span>
                  <span>Automation</span>
                </div>
                <a className="project-link" href="#contact">
                  Ask me about it <span>↗</span>
                </a>
              </div>
            </article>
            </TiltCard>
          </Reveal>

          <Reveal className="project-cta-wrap">
            <TiltCard>
            <article className="project project-cta">
              <div className="cta-emoji">🚧</div>
              <h3>Your idea here?</h3>
              <p>
                Got something brewing? I&apos;m always up for building weird,
                useful, ambitious things.
              </p>
              <a href="#contact" className="btn btn-primary">
                Let&apos;s build it <span>↗</span>
              </a>
            </article>
            </TiltCard>
          </Reveal>
        </div>
      </section>

      {/* ============ BINARY LAB ============ */}
      <BinaryLab />

      {/* ============ SKILLS ============ */}
      <section className="section wrap" id="skills">
        <Reveal>
          <div className="section-head">
            <span className="eyebrow">
              <span className="eyebrow-num">04</span> Toolbox
            </span>
            <h2 className="h2">
              The stuff I <span className="underline-sky">build with</span>.
            </h2>
          </div>
        </Reveal>

        <div className="skills-grid">
          {skills.map((group, i) => (
            <Reveal key={group.title} delay={i * 90}>
              <div className={`skill-card skill-${group.color}`}>
                <div className="skill-head">
                  <span className="skill-emoji">{group.emoji}</span>
                  <h3>{group.title}</h3>
                </div>
                <div className="pills">
                  {group.items.map((item) => (
                    <span className="pill" key={item}>
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ============ CONTACT ============ */}
      <section className="section wrap" id="contact">
        <Reveal>
          <div className="contact">
            <div className="contact-blob contact-blob-1" aria-hidden="true" />
            <div className="contact-blob contact-blob-2" aria-hidden="true" />
            <div className="contact-blob contact-blob-3" aria-hidden="true" />

            <span className="contact-eyebrow">05 — Say hi</span>
            <h2>
              Let&apos;s make something{" "}
              <span className="contact-hl">people remember</span>.
            </h2>
            <p>
              A project, a collab, or just a wild idea you want to talk about —
              my inbox is open. I reply fast. Usually. 😄
            </p>

            <div className="contact-actions">
              <a className="email-btn" href={`mailto:${EMAIL}`}>
                <span className="email-icon">✉</span>
                {EMAIL}
              </a>
              <CopyEmail email={EMAIL} />
            </div>

            <div className="socials">
              <a href={INSTAGRAM} target="_blank" rel="noreferrer">
                <span className="social-icon">◎</span> @_dev.91_
              </a>
              <a href={`mailto:${EMAIL}`}>
                <span className="social-icon">✉</span> Email me
              </a>
            </div>

            <span className="contact-sparkle s1" aria-hidden="true">✦</span>
            <span className="contact-sparkle s2" aria-hidden="true">✦</span>
            <span className="contact-sparkle s3" aria-hidden="true">✦</span>
          </div>
        </Reveal>
      </section>

      {/* ============ FOOTER ============ */}
      <footer className="footer wrap">
        <div className="footer-left">
          <a href="#top" className="logo">
            dev<span className="logo-dot">.</span>
          </a>
          <span>Always dream beyond your means.</span>
        </div>
        <div className="footer-right">
          <LiveClock />
          <span>© 2026 Dev</span>
          <a href="/pricing">Pricing</a>
          <a href="/terms">Terms</a>
          <a href="/privacy">Privacy</a>
          <a href="/refund">Refunds</a>
          <a href="/contact">Contact</a>
          <a href="/ecosystem">Ecosystem ↗</a>
          <a href="#top">Back to top ↑</a>
        </div>
      </footer>
    </main>
  );
}
