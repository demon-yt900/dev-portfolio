import type { Metadata } from "next";
import Terminal from "@/components/terminal/Terminal";
import "./terminal.css";

export const metadata: Metadata = {
  title: "Terminal — a safe browser command line",
  description:
    "Explore the ecosystem with a simulated terminal. Commands, history, themes and easter eggs, all in the browser with no real shell access.",
};

export default function TerminalPage() {
  return (
    <div className="eco-page">
      <header className="term-page-head">
        <div>
          <span className="eco-kicker">Interactive terminal</span>
          <h1>
            Type your way <em>around</em>.
          </h1>
          <p>
            A playful but honest command line: it navigates the site, answers
            questions about the work and switches themes. It has no filesystem,
            no network and no shell — every command is a local simulation.
          </p>
        </div>
        <span className="eco-chip eco-chip-live">Browser only · no shell</span>
      </header>

      <Terminal />
    </div>
  );
}
