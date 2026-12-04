import type { Metadata } from "next";
import SettingsPanel from "@/components/settings/SettingsPanel";
import "./settings.css";

export const metadata: Metadata = {
  title: "Personalisation — theme, accessibility & data",
  description:
    "Choose a theme, accent and interface language, tune motion and contrast, install the app and manage the data stored in your browser.",
};

export default function SettingsPage() {
  return (
    <div className="eco-page">
      <header className="set-page-head">
        <span className="eco-kicker">Personalisation</span>
        <h1>
          Make it <em>yours</em>.
        </h1>
        <p>
          Themes, accents, language labels, motion and contrast live here.
          Everything is stored on this device and applies across the whole
          ecosystem immediately.
        </p>
      </header>

      <SettingsPanel />
    </div>
  );
}
