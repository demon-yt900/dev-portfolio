import type { Metadata } from "next";
import Universe from "@/components/universe/Universe";
import "./universe.css";

export const metadata: Metadata = {
  title: "3D Universe — an interactive solar system",
  description:
    "Explore a canvas-rendered galaxy of projects and skills. Pointer parallax, orbit controls, labels and reduced-motion support, with no WebGL dependency.",
};

export default function UniversePage() {
  return (
    <div className="eco-page">
      <header className="uni-page-head">
        <div>
          <span className="eco-kicker">3D universe</span>
          <h1>
            A solar system of <em>the work</em>.
          </h1>
          <p>
            Each orbit is a layer of the practice: foundations, craft, the
            portfolio, bots, AI, tools and experiments. Move your pointer for
            parallax, click a planet and tune the scene.
          </p>
        </div>
        <span className="eco-chip eco-chip-live">Canvas 2D · no WebGL</span>
      </header>

      <Universe />
    </div>
  );
}
