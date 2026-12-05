import type { Metadata } from "next";
import AiLab from "@/components/ai/AiLab";
import "./ai.css";

const DAILY_LIMIT = Number(process.env.AI_AUTH_VISITOR_DAILY_LIMIT) || 50;

export const metadata: Metadata = {
  title: "BYO AI — Bring Your Own AI",
  description:
    `Chat with BYO AI (Bring Your Own AI) powered by Google Gemini (${DAILY_LIMIT} questions/day for signed-in users, 5/day for anonymous visitors).`,
};

export default function AiPage() {
  return (
    <div className="ai-fullscreen-page">
      <AiLab />
    </div>
  );
}
