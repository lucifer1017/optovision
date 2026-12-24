"use client";

import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import { formatPower, parseNumber } from "@/lib/prescription";

type FieldProps = {
  id: string;
  label: string;
  error?: string;
  className?: string;
  children: ReactNode;
};

/** Label, control and error message. The control must use the same id. */
export function Field({ id, label, error, className, children }: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="text-sm text-muted">
        {label}
      </label>
      {children}
      <p id={`${id}-error`} className="min-h-5 pt-1 text-xs text-danger">
        {error}
      </p>
    </div>
  );
}

export function errorProps(id: string, error?: string) {
  return { id, "aria-invalid": !!error, "aria-describedby": error ? `${id}-error` : undefined };
}

type PowerInputProps = Omit<ComponentProps<"input">, "onChange" | "value" | "id"> & {
  id: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  kind: "signed" | "add" | "axis";
};

/** A prescription number. Up and down arrows step it; leaving it tidies the format. */
export function PowerInput({ id, value, error, onChange, kind, ...rest }: PowerInputProps) {
  function step(direction: 1 | -1) {
    const current = parseNumber(value);
    if (kind === "axis") {
      if (current === null) return onChange("90");
      const next = Math.round(current) + direction;
      return onChange(String(next > 180 ? 1 : next < 1 ? 180 : next));
    }
    const [min, max] = kind === "add" ? [0.25, 4] : [-30, 30];
    const next = Math.round((current ?? 0) * 4 + direction) / 4;
    onChange(formatPower(Math.min(max, Math.max(min, next))));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    step(event.key === "ArrowUp" ? 1 : -1);
  }

  function onBlur() {
    const number = parseNumber(value);
    if (number === null || kind === "axis") return;
    // Never guess a missing sign: leave "2.25" as typed so validation asks.
    const hasSign = /^\s*[+\-\u2212]/.test(value);
    const isExact = Number(number.toFixed(2)) === number;
    if (isExact && (number === 0 || hasSign || kind === "add")) onChange(formatPower(number));
  }

  return (
    <input
      {...rest}
      {...errorProps(id, error)}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      autoComplete="off"
      maxLength={20}
      className="field font-mono text-2xl tabular-nums"
    />
  );
}
