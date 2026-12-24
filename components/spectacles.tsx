"use client";

import * as m from "motion/react-m";
import { useReducedMotion } from "motion/react";
import { useId } from "react";
import type { Eye } from "@/lib/prescription";

/** Lens outlines around (0, 0). Each starts at the bridge, so rims draw outwards. */
export const LENS: Record<Eye, string> = {
  OD: "M118,-58 C116,-92 60,-100 0,-100 C-60,-100 -116,-92 -118,-58 C-123,38 -90,100 0,100 C90,100 123,38 118,-58 Z",
  OS: "M-118,-58 C-116,-92 -60,-100 0,-100 C60,-100 116,-92 118,-58 C123,38 90,100 0,100 C-90,100 -123,38 -118,-58 Z",
};
/** OD is on the left, as when facing the customer. */
export const LENS_X: Record<Eye, number> = { OD: -155, OS: 155 };
export const VIEW_BOX = "-360 -130 720 260";

const GRID = Array.from({ length: 27 }, (_, i) => (i - 13) * 24)
  .map((p) => `M${p},-312 V312 M-312,${p} H312`)
  .join(" ");

const EASE = [0.65, 0, 0.2, 1] as const;
const SETTLE = { type: "spring", stiffness: 170, damping: 26 } as const;

export type LensState = {
  sph: number;
  /** Null when there is no cylinder to show. */
  axis: number | null;
  /** How far the lens moves outwards, from the PD. */
  shift: number;
};

const REST: LensState = { sph: 0, axis: null, shift: 0 };

type Props = {
  lenses?: Record<Eye, LensState>;
  active?: Eye | null;
  /** Draw the frame line by line on first appearance. */
  draw?: boolean;
};

/** The frame as an SVG group, to be placed inside an <svg viewBox={VIEW_BOX}>. */
export function Spectacles({ lenses, active = null, draw = false }: Props) {
  const id = useId();
  const reduced = useReducedMotion();
  const line = (delay: number, duration: number) => ({
    initial: draw ? { pathLength: 0, opacity: 0 } : false,
    transition: reduced
      ? { duration: 0 }
      : { duration, delay, ease: EASE, opacity: { duration: 0.1, delay } },
  });

  const od = lenses?.OD ?? REST;
  const os = lenses?.OS ?? REST;
  const left = -od.shift;
  const right = os.shift;

  return (
    <g fill="none" strokeLinecap="round" stroke="var(--foreground)">
      <defs>
        <linearGradient id={`${id}-coat`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0.1" stopColor="var(--coat-green)" stopOpacity="0.24" />
          <stop offset="0.5" stopColor="var(--coat-violet)" stopOpacity="0.05" />
          <stop offset="0.95" stopColor="var(--coat-violet)" stopOpacity="0.28" />
        </linearGradient>
        <linearGradient id={`${id}-sheen`}>
          <stop offset="0" stopColor="var(--coat-green)" stopOpacity="0" />
          <stop offset="0.45" stopColor="var(--coat-green)" stopOpacity="0.5" />
          <stop offset="0.6" stopColor="var(--coat-violet)" stopOpacity="0.45" />
          <stop offset="1" stopColor="var(--coat-violet)" stopOpacity="0" />
        </linearGradient>
      </defs>

      <m.path
        strokeWidth="3"
        {...line(0.1, 0.4)}
        animate={{
          pathLength: 1,
          opacity: 1,
          d: `M${left - 37},-46 C${left - 20},-66 ${right + 20},-66 ${right + 37},-46`,
        }}
      />

      {(["OD", "OS"] as const).map((eye) => {
        const lens = eye === "OD" ? od : os;
        const side = eye === "OD" ? -1 : 1;
        const lit = active === eye;
        return (
          <g key={eye} transform={`translate(${LENS_X[eye]} 0)`}>
            <m.g initial={false} animate={{ x: side * lens.shift }} transition={SETTLE}>
              <clipPath id={`${id}-${eye}`}>
                <path d={LENS[eye]} />
              </clipPath>

              <g clipPath={`url(#${id}-${eye})`} stroke="none">
                <m.path
                  d={LENS[eye]}
                  fill={`url(#${id}-coat)`}
                  initial={draw ? { opacity: 0 } : false}
                  animate={{ opacity: lit ? 1 : 0.65 }}
                  transition={{ duration: 0.4, delay: draw && !reduced ? 1.2 : 0 }}
                />
                {lenses && (
                  <>
                    <m.path
                      d={GRID}
                      stroke="var(--foreground)"
                      strokeWidth="1"
                      vectorEffect="non-scaling-stroke"
                      initial={false}
                      animate={{
                        // Plus lenses magnify, minus lenses shrink.
                        scale: Math.min(1.9, Math.max(0.5, 1 + lens.sph * 0.06)),
                        opacity: lit ? 0.26 : 0.12,
                      }}
                      transition={SETTLE}
                    />
                    <m.path
                      d="M-160,0 H160"
                      stroke="var(--coat-green)"
                      strokeWidth="2"
                      initial={false}
                      animate={{
                        // Axis runs anticlockwise; SVG rotation runs clockwise.
                        rotate: -(lens.axis ?? 0),
                        opacity: lens.axis === null ? 0 : 0.9,
                      }}
                      transition={SETTLE}
                    />
                  </>
                )}
                {draw && !reduced && (
                  <m.rect
                    y="-110"
                    width="130"
                    height="220"
                    fill={`url(#${id}-sheen)`}
                    initial={{ x: -270 }}
                    animate={{ x: 140 }}
                    transition={{ duration: 1.1, delay: 1.5 + (side + 1) * 0.08, ease: EASE }}
                  />
                )}
              </g>

              <m.path
                d={LENS[eye]}
                strokeWidth="3"
                {...line(0.4, 0.9)}
                animate={{
                  pathLength: 1,
                  opacity: 1,
                  stroke: lit ? "#7df0c4" : "#f1f0ec",
                }}
              />
              <m.path
                d={`M${side * 119},-62 L${side * 150},-68`}
                strokeWidth="3"
                {...line(1.1, 0.4)}
                animate={{ pathLength: 1, opacity: 1 }}
              />
            </m.g>
          </g>
        );
      })}
    </g>
  );
}
