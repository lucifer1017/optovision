"use client";

import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { useCallback, useState } from "react";
import { Intro } from "./intro";
import { PrescriptionForm } from "./prescription-form";

export function Experience() {
  const [entered, setEntered] = useState(false);
  const enter = useCallback(() => setEntered(true), []);

  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="grid flex-1 grid-cols-[minmax(0,1fr)]">
          <AnimatePresence>
            {entered ? <PrescriptionForm key="form" /> : <Intro key="intro" onEnter={enter} />}
          </AnimatePresence>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
