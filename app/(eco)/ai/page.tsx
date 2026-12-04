import type { Metadata } from "next";
import AiLab from "@/components/ai/AiLab";
import "./ai.css";

export const metadata: Metadata = {
  title: "AI Laboratory — Dev's portfolio assistant",
  description:
    "Ask Dev's official portfolio assistant about his projects, skills, technologies and this website. Powered by Google Gemini, limited to 5 questions per visitor per day, with no simulated answers.",
};

export default function AiPage() {
  return (
    <div className="eco-page">
      <header className="ai-page-head">
        <div>
          <span className="eco-kicker">AI laboratory</span>
          <h1>
            Ask Dev&apos;s <em>portfolio assistant</em>.
          </h1>
          <p>
            A Gemini-powered guide to the developer, the projects and everything on
            this website. It answers only from a verified portfolio knowledge base,
            politely redirects unrelated questions, and gives every visitor 5
            questions per day. No provider key means no fake answer.
          </p>
        </div>
        <span className="eco-chip eco-chip-config">Gemini · 5/day</span>
      </header>

      <AiLab />
    </div>
  );
}
