"use client";

import { useRef, type MouseEvent, type ReactNode } from "react";

export default function TiltCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const inner = useRef<HTMLDivElement>(null);

  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const el = inner.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `rotateX(${(-py * 5).toFixed(2)}deg) rotateY(${(
      px * 5
    ).toFixed(2)}deg) translateY(-3px)`;
  };

  const reset = () => {
    if (inner.current) inner.current.style.transform = "";
  };

  return (
    <div className={`tilt-wrap ${className}`} onMouseMove={onMove} onMouseLeave={reset}>
      <div ref={inner} className="tilt-inner">
        {children}
      </div>
    </div>
  );
}
