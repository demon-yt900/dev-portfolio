import type { Metadata } from "next";
import EcosystemShell from "@/components/ecosystem/EcosystemShell";
import "../ecosystem/ecosystem.css";

export const metadata: Metadata = {
  title: "DEV — Ultimate Technology Ecosystem",
  description:
    "A local-first workshop of developer tools, binary art, a sandboxed playground, a Gemini-powered portfolio assistant, a canvas universe, creative utilities and engineering notes.",
};

export default function EcoGroupLayout({ children }: { children: React.ReactNode }) {
  return <EcosystemShell>{children}</EcosystemShell>;
}
