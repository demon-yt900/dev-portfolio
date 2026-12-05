import type { Metadata } from "next";
import HostingDashboard from "@/components/hosting/HostingDashboard";

export const metadata: Metadata = {
  title: "BYO AI Hosting — Universal Hosting & Deployment",
  description:
    "Build, preview, approve, and deploy websites with BYO AI Hosting or your own Vercel / Cloudflare account.",
};

export default function HostingPage() {
  return <HostingDashboard />;
}
