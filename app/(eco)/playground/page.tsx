import type { Metadata } from "next";
import CodePlayground from "@/components/playground/CodePlayground";
import "./playground.css";

export const metadata: Metadata = {
  title: "Code Playground — sandboxed HTML, CSS & JS",
  description:
    "Write HTML, CSS and JavaScript with live preview, a console bridge, responsive widths and a single-file export. Scripts run in a sandboxed iframe.",
};

export default function PlaygroundPage() {
  return (
    <div className="eco-page">
      <header className="pg-page-head">
        <div>
          <span className="eco-kicker">Sandboxed workspace</span>
          <h1>
            Write it. Run it. <em>Break it safely.</em>
          </h1>
          <p>
            A three-panel playground with syntax highlighting, live preview,
            console output and responsive widths. The preview runs in an
            isolated iframe with no same-origin access.
          </p>
        </div>
        <span className="eco-chip eco-chip-live">Sandboxed · no server execution</span>
      </header>

      <CodePlayground />
    </div>
  );
}
