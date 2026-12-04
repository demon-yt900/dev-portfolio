import Link from "next/link";
import { ECO_MODULES, ECO_STATS, type EcoModule } from "@/lib/ecosystem";

const ACCENT: Record<EcoModule["accent"], string> = {
  orange: "#ff6b1a",
  cyan: "#00c8e0",
  lime: "#8bd41f",
  violet: "#8b5cf6",
  pink: "#ff5c9e",
};

const STATUS_LABEL: Record<EcoModule["status"], string> = {
  live: "Live data",
  local: "Runs locally",
  config: "Needs AI key",
};

export default function EcosystemHome() {
  return (
    <div className="eco-page">
      <section className="eco-hero">
        <div className="eco-hero-copy">
          <span className="eco-kicker">Dev ecosystem · v1</span>
          <h1 className="eco-title">
            A developer <em>workspace</em> that actually does things.
          </h1>
          <p className="eco-lead">
            This is not a mockup gallery. It is a working collection of browser
            tools, a binary art studio, a sandboxed playground, a guarded API
            lab, a 3D universe and an AI lab that tells you the truth when no
            provider is configured.
          </p>

          <div className="eco-hero-actions">
            <Link href="/tools" className="eco-btn eco-btn-primary">
              Open the tools <span aria-hidden="true">↗</span>
            </Link>
            <Link href="/studio" className="eco-btn">
              Try Binary Studio <span aria-hidden="true">01</span>
            </Link>
            <Link href="/terminal" className="eco-btn eco-btn-ghost">
              Launch terminal <span aria-hidden="true">&gt;_</span>
            </Link>
          </div>

          <div className="eco-stat-row">
            {ECO_STATS.map((stat) => (
              <div className="eco-stat" key={stat.label}>
                <b>{stat.value}</b>
                <span>{stat.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="eco-hero-art" aria-hidden="true">
          <div className="eco-orbit" />
          <div className="eco-orbit eco-orbit-b" />
          <div className="eco-hero-panel">
            <div className="eco-hero-panel-bar">
              <i />
              <i />
              <i />
              <em>dev@ecosystem:~</em>
            </div>
            <div className="eco-hero-code">
              <div>
                <b>$</b> inspect --modules
              </div>
              <div>✓ tools hub · 20 utilities</div>
              <div>✓ binary studio · canvas</div>
              <div>✓ playground · sandboxed</div>
              <div>✓ api lab · ssrf guarded</div>
              <div>✓ knowledge · 6 notes</div>
              <div className="ok">✓ ready · no tracking scripts</div>
              <div>
                <b>$</b> <span className="eco-caret">▌</span>
              </div>
            </div>
          </div>
          <span className="eco-hero-tag eco-hero-tag-a">20 tools</span>
          <span className="eco-hero-tag eco-hero-tag-b">canvas-first</span>
          <span className="eco-hero-tag eco-hero-tag-c">AI-ready</span>
        </div>
      </section>

      <section className="eco-section" id="modules">
        <div className="eco-section-head">
          <div>
            <span className="eco-kicker">Modules</span>
            <h2>Twelve rooms, one workspace.</h2>
            <p>
              Every card opens a real route. Local tools run in your browser;
              network features say exactly what they need.
            </p>
          </div>
          <Link href="/dashboard" className="eco-btn eco-btn-ghost">
            Command Center ↗
          </Link>
        </div>

        <div className="eco-module-grid">
          {ECO_MODULES.map((module, index) => (
            <Link
              key={module.slug}
              href={module.href}
              className="eco-module-card"
              style={
                {
                  "--module-accent": ACCENT[module.accent],
                } as React.CSSProperties
              }
            >
              <div className="eco-module-top">
                <span className="eco-module-icon">{module.icon}</span>
                <span className="eco-module-kicker">
                  {String(index + 1).padStart(2, "0")} · {module.kicker}
                </span>
              </div>
              <h3>{module.title}</h3>
              <p>{module.description}</p>
              <div className="eco-module-tags">
                {module.tags.map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>
              <div className="eco-module-foot">
                <span>{STATUS_LABEL[module.status]}</span>
                <span aria-hidden="true">↗</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="eco-section">
        <div className="eco-split">
          <article className="eco-feature">
            <span className="eco-chip eco-chip-live">No fake data</span>
            <h3>Honest by design.</h3>
            <p>
              AI responses only exist when a provider key is configured. GitHub
              stats come from the GitHub API and show an unavailable state when
              the request fails. There are no invented testimonials, users or
              uptime numbers anywhere in this workspace.
            </p>
            <ul className="eco-feature-list">
              <li>AI status endpoint checks the server environment.</li>
              <li>GitHub numbers are fetched, not typed into a card.</li>
              <li>Visitor analytics are not installed, so none are shown.</li>
              <li>API lab blocks localhost and private network targets.</li>
            </ul>
          </article>

          <article className="eco-feature">
            <span className="eco-chip">Performance first</span>
            <h3>Local where it matters.</h3>
            <p>
              Image processing, binary art, QR generation, hashing, colour work
              and code previews happen in the browser. Heavy pages are split by
              route so the portfolio stays fast.
            </p>
            <ul className="eco-feature-list">
              <li>Canvas processing never uploads your photo.</li>
              <li>Playground code runs in a sandboxed iframe.</li>
              <li>3D universe falls back for reduced motion.</li>
              <li>Tool preferences stay in localStorage.</li>
            </ul>
          </article>
        </div>
      </section>

      <section className="eco-section">
        <div className="eco-section-head">
          <div>
            <span className="eco-kicker">System</span>
            <h2>Current state, not marketing.</h2>
          </div>
        </div>
        <div className="eco-status-grid">
          <div className="eco-status-card">
            <b>
              <i /> Build
            </b>
            <span>Next.js production candidate</span>
          </div>
          <div className="eco-status-card">
            <b>
              <i style={{ background: "#ffb020" }} /> AI provider
            </b>
            <span>Google Gemini · optional GEMINI_API_KEY</span>
          </div>
          <div className="eco-status-card">
            <b>
              <i style={{ background: "#00c8e0" }} /> Storage
            </b>
            <span>Browser history + server-side AI quota</span>
          </div>
          <div className="eco-status-card">
            <b>
              <i style={{ background: "#8b5cf6" }} /> Production
            </b>
            <span>Unchanged until approved</span>
          </div>
        </div>
      </section>

      <section className="eco-section">
        <div className="eco-feature" style={{ textAlign: "center", padding: "38px 24px" }}>
          <span className="eco-kicker">Start anywhere</span>
          <h3 style={{ fontSize: "clamp(1.8rem, 4vw, 3rem)", margin: "14px 0 10px" }}>
            Pick a tool. Break nothing. Ship something.
          </h3>
          <p style={{ maxWidth: "52ch", margin: "0 auto 22px" }}>
            The portfolio is still at the root. This ecosystem lives beside it,
            so existing links, the QR studio and every current page keep
            working.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <Link href="/tools" className="eco-btn eco-btn-primary">
              Explore tools
            </Link>
            <Link href="/" className="eco-btn">
              Back to portfolio
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
