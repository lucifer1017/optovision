"use client";

import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { useState } from "react";
import { FindCustomer } from "./find-customer";
import { Intro } from "./intro";
import { PrescriptionForm, type FormStart } from "./prescription-form";

type Screen = { name: "intro"; returning: boolean } | { name: "find"; phone?: string } | { name: "form"; start: FormStart };

export function Experience() {
  const [screen, setScreen] = useState<Screen>({ name: "intro", returning: false });

  function show(next: Screen) {
    setScreen(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const home = () => show({ name: "intro", returning: true });
  const find = (phone?: string) => show({ name: "find", phone });
  const add = (start: FormStart = {}) => show({ name: "form", start });

  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <div className="grid flex-1 grid-cols-[minmax(0,1fr)]">
          <AnimatePresence>
            {screen.name === "intro" && (
              <Intro key="intro" quick={screen.returning} onFind={() => find()} onNew={() => add()} />
            )}
            {screen.name === "find" && (
              <FindCustomer
                key="find"
                initialPhone={screen.phone}
                onHome={home}
                onAdd={add}
              />
            )}
            {screen.name === "form" && (
              <PrescriptionForm key="form" start={screen.start} onHome={home} onFind={find} />
            )}
          </AnimatePresence>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
