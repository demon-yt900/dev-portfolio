import type { Metadata } from "next";
import KnowledgeHub from "@/components/knowledge/KnowledgeHub";
import "./knowledge.css";

export const metadata: Metadata = {
  title: "Knowledge Hub — engineering notes",
  description:
    "Practical notes on browser image processing, SSRF defences, iframe sandboxing, streaming AI, fast tool interfaces and generative canvas art.",
};

export default function KnowledgePage() {
  return (
    <div className="eco-page">
      <header className="kh-page-head">
        <div>
          <span className="eco-kicker">Knowledge hub</span>
          <h1>
            Notes from <em>building the thing</em>.
          </h1>
          <p>
            Short, practical write-ups on the engineering behind this ecosystem:
            what worked, what is risky and what to copy. No listicles, no
            invented benchmarks.
          </p>
        </div>
        <span className="eco-chip eco-chip-live">6 notes · local rendering</span>
      </header>

      <KnowledgeHub />
    </div>
  );
}
