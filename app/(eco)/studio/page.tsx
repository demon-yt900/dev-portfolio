import type { Metadata } from "next";
import BinaryStudio from "@/components/studio/BinaryStudio";
import "./studio.css";

export const metadata: Metadata = {
  title: "Binary Art Studio — photos, ASCII and matrix rain",
  description:
    "Turn photos into binary portraits or ASCII art, convert text to binary and generate matrix rain. Tune, animate and export PNG, SVG or TXT locally.",
};

export default function StudioPage() {
  return (
    <div className="eco-page">
      <header className="studio-page-head">
        <div>
          <span className="eco-kicker">Signature lab</span>
          <h1>
            Turn anything into <em>0s and 1s</em>.
          </h1>
          <p>
            Upload a photo, pick a preset and shape the output with detail,
            contrast, brightness, threshold and colour. Export a crisp PNG, a
            scalable SVG or plain TXT. Everything is processed in this browser.
          </p>
        </div>
        <span className="eco-chip eco-chip-live">100% local · canvas</span>
      </header>

      <BinaryStudio />
    </div>
  );
}
