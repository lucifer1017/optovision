"use client";

import * as m from "motion/react-m";
import { useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useId } from "react";
import { LENS, LENS_X, Spectacles, VIEW_BOX } from "./spectacles";

const FOLLOW = { stiffness: 60, damping: 20 };
const WORD = {
  y: -8,
  textAnchor: "middle",
  dominantBaseline: "central",
  fontSize: 138,
  letterSpacing: "-0.05em",
  fill: "var(--foreground)",
  className: "font-medium",
} as const;

/** The word is out of focus everywhere except through the lenses. */
export function Intro({ onEnter }: { onEnter: () => void }) {
  const id = useId();
  const reduced = useReducedMotion();

  // Pointer position from the centre, -0.5 to 0.5.
  const pointerX = useSpring(useMotionValue(0), FOLLOW);
  const pointerY = useSpring(useMotionValue(0), FOLLOW);
  const x = useTransform(pointerX, [-0.5, 0.5], [-60, 60]);
  const y = useTransform(pointerY, [-0.5, 0.5], [-34, 34]);
  const rotateY = useTransform(pointerX, [-0.5, 0.5], [-9, 9]);
  const rotateX = useTransform(pointerY, [-0.5, 0.5], [7, -7]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const isShortcut = event.ctrlKey || event.metaKey || event.altKey;
      if (isShortcut || event.repeat || /^(Tab|Shift|Escape|F\d+)$/.test(event.key)) return;
      event.preventDefault(); // Don't type this key into the form that opens.
      onEnter();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onEnter]);

  const appear = (delay: number, duration = 0.8) => ({
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: reduced ? 0.2 : duration, delay: reduced ? 0 : delay },
  });

  return (
    <m.main
      className="flex min-h-svh cursor-pointer flex-col items-center justify-center gap-16 overflow-hidden px-4 perspective-distant [grid-area:1/1]"
      onClick={onEnter}
      onPointerMove={(event) => {
        if (reduced || event.pointerType === "touch") return;
        pointerX.set(event.clientX / window.innerWidth - 0.5);
        pointerY.set(event.clientY / window.innerHeight - 0.5);
      }}
      exit={{ opacity: 0, pointerEvents: "none" }}
      transition={{ duration: reduced ? 0.2 : 0.45, delay: reduced ? 0 : 0.2 }}
    >
      <h1 className="sr-only">Optovision</h1>
      {/* Leaving pushes the view through the left-hand lens. */}
      <m.div
        className="w-full max-w-5xl"
        style={{ originX: 0.285, originY: 0.5 }}
        exit={{ scale: 7 }}
        transition={{ duration: 0.7, ease: [0.6, 0, 0.3, 1] }}
      >
        <m.svg
          viewBox={VIEW_BOX}
          className="w-full overflow-visible"
          style={{ rotateX, rotateY }}
          aria-hidden="true"
        >
          <clipPath id={id}>
            <m.path d={LENS.OD} style={{ x: useTransform(x, (v) => v + LENS_X.OD), y }} />
            <m.path d={LENS.OS} style={{ x: useTransform(x, (v) => v + LENS_X.OS), y }} />
          </clipPath>
          <m.g {...appear(0.2, 1.2)}>
            <text {...WORD} opacity="0.4" style={{ filter: "blur(9px)" }}>
              Optovision
            </text>
          </m.g>
          <m.g {...appear(1.3)}>
            {/* Hide the blurred word inside the lenses, then show it sharp. */}
            <g clipPath={`url(#${id})`}>
              <rect x="-600" y="-300" width="1200" height="600" fill="var(--background)" />
              <text {...WORD}>Optovision</text>
            </g>
          </m.g>
          <m.g style={{ x, y }}>
            <Spectacles draw />
          </m.g>
        </m.svg>
      </m.div>
      <m.div {...appear(2)}>
        <button type="button" className="button-primary">
          New prescription
        </button>
      </m.div>
    </m.main>
  );
}
