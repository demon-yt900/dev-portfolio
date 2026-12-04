import type { Metadata } from "next";
import type { ReactNode } from "react";
import EcosystemShell from "@/components/ecosystem/EcosystemShell";
import "./ecosystem.css";

export const metadata: Metadata = {
  title: {
    default: "Dev Ecosystem — Developer Tools, AI Lab & Creative Studio",
    template: "%s — Dev Ecosystem",
  },
  description:
    "A premium developer technology ecosystem by Dev: 20 browser tools, a binary art studio, sandboxed playground, AI lab, 3D universe, API testing lab, terminal and engineering knowledge hub.",
  openGraph: {
    title: "Dev Ecosystem — Developer Tools, AI Lab & Creative Studio",
    description:
      "20 browser tools, binary art, a sandboxed playground, AI lab, 3D universe, API lab and more.",
    type: "website",
  },
};

export default function EcosystemLayout({ children }: { children: ReactNode }) {
  return <EcosystemShell>{children}</EcosystemShell>;
}
