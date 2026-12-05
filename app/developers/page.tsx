import type { Metadata } from "next";
import DeveloperDashboard from "@/components/developers/DeveloperDashboard";

export const metadata: Metadata = {
  title: "BYO AI Developers — API Tokens & Documentation",
  description:
    "Create and manage scoped BYO AI API tokens, monitor usage analytics, and integrate BYO AI into your apps.",
};

export default function DevelopersPage() {
  return <DeveloperDashboard />;
}
