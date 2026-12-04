import type { Metadata } from "next";
import Dashboard from "@/components/dashboard/Dashboard";
import "./dashboard.css";

export const metadata: Metadata = {
  title: "Command Center — real data, honest health",
  description:
    "Project status, verified GitHub repository data, local tool usage, favourites and browser health. No invented analytics.",
};

export default function DashboardPage() {
  return (
    <div className="eco-page">
      <header className="dash-page-head">
        <span className="eco-kicker">Command center</span>
        <h1>
          The state of <em>the ecosystem</em>.
        </h1>
        <p>
          A dashboard that only shows what it can verify: live public GitHub
          data, your local tool usage, installed modules and browser health. If a
          source fails, the panel says so instead of filling the gap with a
          number.
        </p>
      </header>

      <Dashboard />
    </div>
  );
}
