import type { Metadata } from "next";
import ToolHub from "@/components/tools/ToolHub";
import "./tools.css";

export const metadata: Metadata = {
  title: "Developer Tools — 20 browser utilities",
  description:
    "Format JSON, decode JWTs, generate hashes, test regex, convert colours, compare diffs and more. All 20 tools run locally in your browser.",
};

export default function ToolsPage() {
  return (
    <div className="eco-page">
      <header className="tool-page-head">
        <div>
          <span className="eco-kicker">Tools hub</span>
          <h1>
            Twenty utilities. <em>Zero uploads.</em>
          </h1>
          <p>
            A practical workbench for the things developers do ten times a day.
            Everything here runs in your browser; favourites, recents and usage
            counts stay on this device.
          </p>
        </div>
        <span className="eco-chip eco-chip-live">Local only · no tracking</span>
      </header>

      <ToolHub />
    </div>
  );
}
