import type { Metadata } from "next";
import CreativeStudio from "@/components/creative/CreativeStudio";
import "./creative.css";

export const metadata: Metadata = {
  title: "Creative Studio — images, palettes, gradients & favicons",
  description:
    "Resize and compress images, extract colour palettes, build CSS gradients and shadows, generate favicons and scan QR codes. All local, no uploads.",
};

export default function CreativePage() {
  return (
    <div className="eco-page">
      <header className="crt-page-head">
        <div>
          <span className="eco-kicker">Creative studio</span>
          <h1>
            Make assets <em>without opening five tabs</em>.
          </h1>
          <p>
            Resize and compress an image, pull a palette, build a gradient with a
            matching shadow, export a full favicon set or decode a QR code. Every
            operation runs in this browser.
          </p>
        </div>
        <span className="eco-chip eco-chip-live">Local canvas · no uploads</span>
      </header>

      <CreativeStudio />
    </div>
  );
}
