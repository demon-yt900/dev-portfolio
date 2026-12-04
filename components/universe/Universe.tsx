"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useEco } from "@/components/ecosystem/EcosystemShell";

type Planet = {
  id: string;
  name: string;
  role: string;
  color: string;
  glow: string;
  radius: number;
  orbit: number;
  speed: number;
  tilt: number;
  note: string;
  facts: string[];
};

const PLANETS: Planet[] = [
  {
    id: "mercury",
    name: "Mercury",
    role: "Core",
    color: "#c9c2b6",
    glow: "#8d8579",
    radius: 3.4,
    orbit: 62,
    speed: 1.65,
    tilt: 0.2,
    note: "The innermost ring: foundations, HTML, CSS, the basics done properly.",
    facts: ["Semantic markup", "Responsive layout", "Design systems"],
  },
  {
    id: "venus",
    name: "Venus",
    role: "Craft",
    color: "#ffb27a",
    glow: "#ff7a33",
    radius: 5.2,
    orbit: 92,
    speed: 1.2,
    tilt: 0.45,
    note: "Craft and motion. Interfaces that feel considered rather than generated.",
    facts: ["Interaction design", "Animation", "Accessibility"],
  },
  {
    id: "earth",
    name: "Earth",
    role: "Home",
    color: "#6fd3ff",
    glow: "#2f9fe0",
    radius: 6,
    orbit: 128,
    speed: 0.92,
    tilt: 0.1,
    note: "The portfolio itself: React, Next.js and a lot of stubborn attention to detail.",
    facts: ["Next.js 15", "React 19", "TypeScript"],
  },
  {
    id: "mars",
    name: "Mars",
    role: "Bots",
    color: "#ff7b62",
    glow: "#d24b32",
    radius: 4.6,
    orbit: 164,
    speed: 0.74,
    tilt: 0.6,
    note: "Automation orbit: Telegram bots, order flows and integrations that run without babysitting.",
    facts: ["Telegram API", "Automation", "Webhooks"],
  },
  {
    id: "jupiter",
    name: "Jupiter",
    role: "AI",
    color: "#ffd166",
    glow: "#d9a02a",
    radius: 9.5,
    orbit: 214,
    speed: 0.52,
    tilt: 0.3,
    note: "The AI laboratory: LLM products, prompt engineering and agent workflows.",
    facts: ["Prompt design", "Streaming", "Agents"],
  },
  {
    id: "saturn",
    name: "Saturn",
    role: "Tools",
    color: "#d8c4ff",
    glow: "#9a7cff",
    radius: 8,
    orbit: 268,
    speed: 0.4,
    tilt: 0.8,
    note: "A ring of twenty local utilities — the small things that save a day of friction.",
    facts: ["20 tools", "Local-first", "Zero uploads"],
  },
  {
    id: "neptune",
    name: "Neptune",
    role: "Frontier",
    color: "#7ee0ff",
    glow: "#3aa9d6",
    radius: 6.6,
    orbit: 320,
    speed: 0.3,
    tilt: 0.5,
    note: "The edge: 3D experiments, canvas art and whatever is next.",
    facts: ["Canvas 2D", "Binary art", "Experiments"],
  },
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export default function Universe() {
  const { toast, settings } = useEco();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [speed, setSpeed] = useState(1);
  const [density, setDensity] = useState(260);
  const [zoom, setZoom] = useState(1);
  const [labels, setLabels] = useState(true);
  const [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState<string>("earth");
  const [sound, setSound] = useState(false);
  const [fps, setFps] = useState(60);

  const stateRef = useRef({
    pointer: { x: 0, y: 0, tx: 0, ty: 0 },
    speed: 1,
    zoom: 1,
    paused: false,
    labels: true,
    stars: [] as { x: number; y: number; z: number; size: number }[],
    hits: [] as { id: string; x: number; y: number; r: number }[],
    selected: "earth",
  });

  useEffect(() => {
    stateRef.current.speed = speed;
    stateRef.current.zoom = zoom;
    stateRef.current.paused = paused;
    stateRef.current.labels = labels;
    stateRef.current.selected = selected;
  }, [labels, paused, selected, speed, zoom]);

  /* star field generation */
  useEffect(() => {
    stateRef.current.stars = Array.from({ length: density }, () => ({
      x: (Math.random() - 0.5) * 2.4,
      y: (Math.random() - 0.5) * 2.4,
      z: Math.random() * 2 + 0.15,
      size: Math.random() * 1.5 + 0.35,
    }));
  }, [density]);

  /* pointer parallax */
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onMove = (event: globalThis.PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      stateRef.current.pointer.tx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      stateRef.current.pointer.ty = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    const onLeave = () => {
      stateRef.current.pointer.tx = 0;
      stateRef.current.pointer.ty = 0;
    };
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerleave", onLeave);
    return () => {
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  const pickPlanet = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
      let found: string | null = null;
      for (const hit of stateRef.current.hits) {
        if (Math.hypot(hit.x - x, hit.y - y) <= hit.r + 10) {
          found = hit.id;
          break;
        }
      }
      if (found) setSelected(found);
    },
    []
  );

  /* main animation */
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let frame = 0;
    let time = 0;
    let last = performance.now();
    let frames = 0;
    let fpsTimer = 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const draw = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const state = stateRef.current;
      if (!state.paused) time += (dt / 1000) * (reduce ? 0.25 : state.speed);

      frames++;
      fpsTimer += dt;
      if (fpsTimer > 700) {
        setFps(Math.round((frames * 1000) / fpsTimer));
        frames = 0;
        fpsTimer = 0;
      }

      state.pointer.x += (state.pointer.tx - state.pointer.x) * 0.05;
      state.pointer.y += (state.pointer.ty - state.pointer.y) * 0.05;

      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const cx = w / 2;
      const cy = h / 2;
      const unit = Math.min(w, h) / 760;
      const scale = unit * state.zoom;

      ctx.clearRect(0, 0, w, h);

      const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.8);
      bg.addColorStop(0, "#151127");
      bg.addColorStop(0.45, "#0a0913");
      bg.addColorStop(1, "#050409");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      /* nebula wash */
      const neb = ctx.createRadialGradient(
        cx - 120 + state.pointer.x * 30,
        cy - 80 + state.pointer.y * 30,
        10,
        cx,
        cy,
        Math.max(w, h) * 0.6
      );
      neb.addColorStop(0, "rgba(255, 122, 31, 0.10)");
      neb.addColorStop(0.4, "rgba(122, 76, 255, 0.07)");
      neb.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = neb;
      ctx.fillRect(0, 0, w, h);

      /* stars with depth parallax */
      for (const star of state.stars) {
        const depth = 1 / (star.z + 0.35);
        const px = cx + (star.x * w * 0.55) * depth + state.pointer.x * (18 / star.z);
        const py = cy + (star.y * h * 0.55) * depth + state.pointer.y * (14 / star.z);
        const alpha = clamp(0.25 + (1 - star.z / 2.2) * 0.7, 0.1, 0.95);
        const twinkle = 0.7 + Math.sin(time * 1.6 + star.x * 12) * 0.3;
        ctx.fillStyle = `rgba(${220 + star.z * 10}, ${226 - star.z * 8}, 255, ${alpha * twinkle})`;
        ctx.beginPath();
        ctx.arc(px, py, star.size * depth, 0, Math.PI * 2);
        ctx.fill();
      }

      /* orbit rings */
      ctx.save();
      ctx.translate(cx, cy);
      const tiltX = 0.52 + state.pointer.y * 0.08;
      const rotate = state.pointer.x * 0.18;

      for (const planet of PLANETS) {
        ctx.beginPath();
        ctx.ellipse(0, 0, planet.orbit * scale, planet.orbit * scale * tiltX, rotate, 0, Math.PI * 2);
        ctx.strokeStyle =
          state.selected === planet.id ? "rgba(255, 138, 61, 0.55)" : "rgba(150, 160, 200, 0.13)";
        ctx.lineWidth = state.selected === planet.id ? 1.6 : 1;
        ctx.stroke();
      }

      /* sun */
      const sunPulse = 1 + Math.sin(time * 1.4) * 0.05;
      const sunR = 17 * scale * sunPulse;
      const sunGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, sunR * 5.4);
      sunGlow.addColorStop(0, "rgba(255, 240, 210, 0.95)");
      sunGlow.addColorStop(0.22, "rgba(255, 160, 60, 0.55)");
      sunGlow.addColorStop(0.55, "rgba(255, 96, 20, 0.16)");
      sunGlow.addColorStop(1, "rgba(255, 96, 20, 0)");
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(0, 0, sunR * 5.4, 0, Math.PI * 2);
      ctx.fill();

      const sunCore = ctx.createRadialGradient(-sunR * 0.25, -sunR * 0.25, 0, 0, 0, sunR);
      sunCore.addColorStop(0, "#fff6e0");
      sunCore.addColorStop(0.6, "#ffb347");
      sunCore.addColorStop(1, "#ff6b1a");
      ctx.fillStyle = sunCore;
      ctx.beginPath();
      ctx.arc(0, 0, sunR, 0, Math.PI * 2);
      ctx.fill();

      state.hits = [];

      /* planets */
      for (const planet of PLANETS) {
        const angle = time * planet.speed * 0.42 + planet.tilt * Math.PI * 2;
        const ox = Math.cos(angle) * planet.orbit * scale;
        const oy = Math.sin(angle) * planet.orbit * scale * tiltX;
        const ox2 = ox * Math.cos(rotate) - oy * Math.sin(rotate);
        const oy2 = ox * Math.sin(rotate) + oy * Math.cos(rotate);
        const x = ox2;
        const y = oy2;
        const depthScale = 0.78 + (Math.sin(angle) * 0.5 + 0.5) * 0.44;
        const r = Math.max(2, planet.radius * scale * depthScale * 1.35);
        const active = state.selected === planet.id;

        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 3.6);
        glow.addColorStop(0, `${planet.glow}55`);
        glow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, r * 3.6, 0, Math.PI * 2);
        ctx.fill();

        const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
        body.addColorStop(0, "#ffffff");
        body.addColorStop(0.18, planet.color);
        body.addColorStop(1, planet.glow);
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();

        if (active) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(x, y, r + 6, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (planet.id === "saturn") {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(-0.35);
          ctx.strokeStyle = "rgba(216, 196, 255, 0.62)";
          ctx.lineWidth = Math.max(1, 1.6 * scale);
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.9, r * 0.5, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        if (state.labels) {
          ctx.font = `600 ${Math.max(9, 11 * scale)}px ui-monospace, monospace`;
          ctx.fillStyle = active ? "#ffb27a" : "rgba(210, 214, 235, 0.62)";
          ctx.fillText(planet.name, x + r + 7, y + 3);
        }

        const screenX = cx + x;
        const screenY = cy + y;
        state.hits.push({ id: planet.id, x: screenX, y: screenY, r });
      }
      ctx.restore();

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  const selectedPlanet = PLANETS.find((planet) => planet.id === selected) || PLANETS[2];

  const toggleSound = async () => {
    if (sound) {
      setSound(false);
      toast("Ambient tone off");
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audio = new AudioCtx();
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.value = 174;
      gain.gain.value = 0.02;
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start();
      setTimeout(() => {
        gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 1.4);
        setTimeout(() => {
          osc.stop();
          void audio.close();
        }, 1500);
      }, 1600);
      setSound(true);
      toast("Short ambient tone playing");
      setTimeout(() => setSound(false), 3200);
    } catch {
      toast("Audio is not available in this browser");
    }
  };

  return (
    <div className="uni">
      <div className="uni-stage" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="uni-canvas"
          onPointerDown={pickPlanet}
          aria-label="Interactive solar system. Click a planet to read about it."
          role="img"
        />
        <div className="uni-hud">
          <span className="uni-hud-item">● {fps} fps</span>
          <span className="uni-hud-item">{density} stars</span>
          <span className="uni-hud-item">{paused ? "paused" : "orbiting"}</span>
          <span className="uni-hud-hint">drag your pointer · click a planet</span>
        </div>
        <div className="uni-legend">
          {PLANETS.map((planet) => (
            <button
              key={planet.id}
              type="button"
              className={selected === planet.id ? "is-active" : ""}
              onClick={() => setSelected(planet.id)}
            >
              <i style={{ background: planet.color }} />
              {planet.name}
            </button>
          ))}
        </div>
      </div>

      <div className="uni-side">
        <div className="uni-panel">
          <span className="eco-kicker">Selected orbit</span>
          <h2>
            <i style={{ background: selectedPlanet.color }} />
            {selectedPlanet.name}
            <small>{selectedPlanet.role}</small>
          </h2>
          <p>{selectedPlanet.note}</p>
          <div className="uni-facts">
            {selectedPlanet.facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </div>
        </div>

        <div className="uni-panel">
          <span className="eco-kicker">Controls</span>
          <label className="uni-control">
            Orbit speed <b>{speed.toFixed(1)}×</b>
            <input
              type="range"
              min={0}
              max={3}
              step={0.1}
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
            />
          </label>
          <label className="uni-control">
            Star density <b>{density}</b>
            <input
              type="range"
              min={80}
              max={520}
              step={20}
              value={density}
              onChange={(event) => setDensity(Number(event.target.value))}
            />
          </label>
          <label className="uni-control">
            Zoom <b>{zoom.toFixed(1)}×</b>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.05}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
            />
          </label>
          <div className="uni-actions">
            <button type="button" className="eco-btn" onClick={() => setPaused((value) => !value)}>
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              className={`eco-btn${labels ? " eco-btn-primary" : ""}`}
              onClick={() => setLabels((value) => !value)}
              aria-pressed={labels}
            >
              Labels
            </button>
            <button
              type="button"
              className={`eco-btn${sound ? " eco-btn-primary" : ""}`}
              onClick={() => void toggleSound()}
              disabled={settings.reducedMotion}
              title={settings.reducedMotion ? "Sound is disabled while reduced motion is on" : undefined}
            >
              {sound ? "Tone on" : "Tone"}
            </button>
          </div>
          <p className="uni-note">
            Rendered with Canvas 2D, no WebGL dependency. Pointer parallax and
            orbits respect reduced-motion settings.
          </p>
        </div>
      </div>
    </div>
  );
}
