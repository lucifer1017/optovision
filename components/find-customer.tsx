"use client";

import * as m from "motion/react-m";
import { useState, useTransition, type FormEvent } from "react";
import { findCustomers, type CustomerRecord, type StoredPrescription } from "@/app/actions";
import { EYES } from "@/lib/prescription";
import { EyeReadingView } from "./eye-reading";
import { Field, errorProps } from "./power-input";
import type { FormStart } from "./prescription-form";

type Props = {
  onHome: () => void;
  /** Open the form for a customer who was found, or for a new number. */
  onAdd: (start: FormStart) => void;
};

/** Look up everyone on a phone number, with their prescription history. */
export function FindCustomer({ onHome, onAdd }: Props) {
  const [phone, setPhone] = useState("+91 ");
  const [error, setError] = useState<string>();
  const [found, setFound] = useState<{ phone: string; customers: CustomerRecord[] } | null>(null);
  const [searching, startSearching] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (searching) return;
    setError(undefined);
    setFound(null);
    startSearching(async () => {
      try {
        const result = await findCustomers(phone);
        if (result.status === "ok") setFound(result);
        else if (result.status === "invalid") setError(result.error);
        else setError("Couldn't search just now. Try again.");
      } catch {
        setError("Couldn't search just now. Try again."); // The server could not be reached.
      }
    });
  }

  return (
    <m.main
      className="mx-auto w-full max-w-3xl px-5 py-16 [grid-area:1/1] sm:px-8"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, delay: 0.3, ease: [0.2, 0.7, 0.2, 1] }}
    >
      <header className="mb-8 flex items-end justify-between gap-4">
        <h1 className="text-4xl font-light tracking-tight sm:text-5xl">Find customer</h1>
        <button type="button" className="button-quiet pb-1 text-sm" onClick={onHome}>
          Home
        </button>
      </header>

      <form onSubmit={onSubmit} noValidate className="flex items-center gap-6">
        <Field id="lookup" label="Phone" error={error} className="flex-1">
          <input
            {...errorProps("lookup", error)}
            className="field text-2xl tabular-nums"
            type="tel"
            autoFocus
            autoComplete="off"
            readOnly={searching}
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              setError(undefined);
              setFound(null);
            }}
          />
        </Field>
        <button type="submit" className="button-primary" disabled={searching}>
          {searching ? "Finding" : "Find"}
        </button>
      </form>

      <p role="status" className="min-h-6 pt-2 text-sm text-muted">
        {found && summary(found.customers.length)}
      </p>

      {found && (
        <m.div
          className="mt-6 grid gap-12"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          {found.customers.map((customer) => (
            <Customer key={customer.id} customer={customer} onAdd={() => onAdd({ customer })} />
          ))}
          <button
            type="button"
            className={`justify-self-start ${found.customers.length ? "button-quiet" : "button-primary"}`}
            onClick={() => onAdd({ phone: found.phone })}
          >
            {found.customers.length ? "Add someone else on this number" : "Add new customer"}
          </button>
        </m.div>
      )}
    </m.main>
  );
}

function summary(count: number) {
  if (count === 0) return "No customer has this number.";
  return count === 1 ? "1 customer has this number." : `${count} customers share this number.`;
}

function Customer({ customer, onAdd }: { customer: CustomerRecord; onAdd: () => void }) {
  return (
    <article className="border-t border-line pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-3xl font-light break-words">{customer.fullName}</h2>
          <p className="mt-1 text-sm break-all text-muted">
            {[customer.phone, customer.email].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button type="button" className="button-primary" onClick={onAdd}>
          New prescription
        </button>
      </div>
      {customer.prescriptions.length === 0 && (
        <p className="mt-6 text-muted">No prescriptions yet.</p>
      )}
      <ol className="mt-6 grid gap-8">
        {customer.prescriptions.map((prescription) => (
          <PastPrescription key={prescription.id} prescription={prescription} />
        ))}
      </ol>
    </article>
  );
}

function PastPrescription({ prescription }: { prescription: StoredPrescription }) {
  const { examDate, pdTotal, vertexDistance, notes } = prescription;
  const date = new Date(`${examDate}T00:00`).toLocaleDateString("en-IN", { dateStyle: "long" });
  const extras = [pdTotal && `PD ${pdTotal} mm`, vertexDistance && `Vertex ${vertexDistance} mm`];

  return (
    <li className="border-l border-line pl-5">
      <p className="mb-4 flex flex-wrap gap-x-6 text-sm text-muted">
        <time dateTime={examDate} className="text-foreground">
          {date}
        </time>
        {extras.filter(Boolean).map((text) => (
          <span key={text} className="font-mono">
            {text}
          </span>
        ))}
      </p>
      <div className="grid gap-6 sm:grid-cols-2">
        {EYES.map((eye) => (
          <EyeReadingView key={eye} eye={eye} reading={prescription[eye]} />
        ))}
      </div>
      {notes && <p className="mt-4 text-sm break-words whitespace-pre-wrap">{notes}</p>}
    </li>
  );
}
