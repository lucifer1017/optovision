"use client";

import * as m from "motion/react-m";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { findCustomers, updateCustomer } from "@/app/actions";
import { EYES, type FieldErrors } from "@/lib/prescription";
import type { CustomerRecord, StoredPrescription } from "@/lib/records";
import { EyeReadingView } from "./eye-reading";
import { Field, errorProps } from "./power-input";
import type { FormStart } from "./prescription-form";

type Props = {
  /** Search for this number straight away. */
  initialPhone?: string;
  onHome: () => void;
  /** Open the form for a customer or prescription that was found, or for a new number. */
  onAdd: (start: FormStart) => void;
};

/** Look up everyone on a phone number, with their prescription history. */
export function FindCustomer({ initialPhone, onHome, onAdd }: Props) {
  const [phone, setPhone] = useState(initialPhone ?? "+91 ");
  const [error, setError] = useState<string>();
  const [found, setFound] = useState<{ phone: string; customers: CustomerRecord[] } | null>(null);
  const [searching, startSearching] = useTransition();

  function search(number: string) {
    startSearching(async () => {
      try {
        const result = await findCustomers(number);
        if (result.status === "ok") setFound(result);
        else if (result.status === "invalid") setError(result.error);
        else setError("Couldn't search just now. Try again.");
      } catch {
        setError("Couldn't search just now. Try again."); // The server could not be reached.
      }
    });
  }

  useEffect(() => {
    if (initialPhone) search(initialPhone);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the screen opens
  }, []);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (searching) return;
    setError(undefined);
    setFound(null);
    search(phone);
  }

  /** Show the saved details, following the customer if the number changed. */
  function onChanged(newPhone: string) {
    setPhone(newPhone);
    setFound(null);
    search(newPhone);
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
            autoFocus={!initialPhone}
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
            <Customer
              key={customer.id}
              customer={customer}
              onAdd={onAdd}
              onChanged={onChanged}
            />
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

type CustomerProps = {
  customer: CustomerRecord;
  onAdd: (start: FormStart) => void;
  /** Called with the phone number the customer now has. */
  onChanged: (phone: string) => void;
};

function Customer({ customer, onAdd, onChanged }: CustomerProps) {
  const [editing, setEditing] = useState(false);

  return (
    <article className="border-t border-line pt-6">
      {editing ? (
        <EditCustomer customer={customer} onCancel={() => setEditing(false)} onSaved={onChanged} />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-3xl font-light break-words">{customer.fullName}</h2>
            <p className="mt-1 text-sm break-all text-muted">
              {[customer.phone, customer.email].filter(Boolean).join(" · ")}
            </p>
            <button
              type="button"
              className="button-quiet mt-2 text-sm"
              onClick={() => setEditing(true)}
            >
              Edit details
            </button>
          </div>
          <button type="button" className="button-primary" onClick={() => onAdd({ customer })}>
            New prescription
          </button>
        </div>
      )}
      {customer.prescriptions.length === 0 && (
        <p className="mt-6 text-muted">No prescriptions yet.</p>
      )}
      <ol className="mt-6 grid gap-8">
        {customer.prescriptions.map((prescription) => (
          <PastPrescription
            key={prescription.id}
            prescription={prescription}
            onEdit={() => onAdd({ customer, editing: prescription })}
          />
        ))}
      </ol>
    </article>
  );
}

type EditCustomerProps = {
  customer: CustomerRecord;
  onCancel: () => void;
  onSaved: (phone: string) => void;
};

function EditCustomer({ customer, onCancel, onSaved }: EditCustomerProps) {
  const [values, setValues] = useState({
    fullName: customer.fullName,
    phone: customer.phone,
    email: customer.email ?? "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState("");
  /** Other names on the new number, which saving again accepts. */
  const [sharing, setSharing] = useState<string[]>([]);
  const [saving, startSaving] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setErrors({});
    setMessage("");
    startSaving(async () => {
      try {
        const result = await updateCustomer(customer.id, values, sharing.length > 0);
        if (result.status === "saved") onSaved(result.phone);
        else if (result.status === "invalid") setErrors(result.errors);
        else if (result.status === "shared") setSharing(result.names);
        else if (result.status === "duplicate") {
          setMessage("Another customer already has this name and number.");
        } else setMessage("Couldn't save the changes. Try again.");
      } catch {
        setMessage("Couldn't save the changes. Try again."); // The server could not be reached.
      }
    });
  }

  const field = (name: keyof typeof values, label: string, type: string, className?: string) => {
    const id = `${customer.id}.${name}`;
    return (
      <Field id={id} label={label} error={errors[name]} className={className}>
        <input
          {...errorProps(id, errors[name])}
          className="field"
          type={type}
          autoFocus={name === "fullName"}
          autoComplete="off"
          readOnly={saving}
          value={values[name]}
          onChange={(event) => {
            setValues({ ...values, [name]: event.target.value });
            setErrors({ ...errors, [name]: "" });
            setMessage("");
            setSharing([]);
          }}
        />
      </Field>
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate>
      <div className="grid gap-x-10 gap-y-1 sm:grid-cols-2">
        {field("fullName", "Full name", "text", "sm:col-span-2")}
        {field("phone", "Phone", "tel")}
        {field("email", "Email (optional)", "email")}
      </div>
      <p role="alert" className="min-h-6 text-sm break-words">
        {message && <span className="text-danger">{message}</span>}
        {sharing.length > 0 && `This number is also used by ${sharing.join(", ")}.`}
      </p>
      <div className="mt-3 flex items-center gap-6">
        <button type="submit" className="button-primary" disabled={saving}>
          {saving ? "Saving" : sharing.length > 0 ? "Share this number" : "Save changes"}
        </button>
        <button type="button" className="button-quiet" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

type PastPrescriptionProps = { prescription: StoredPrescription; onEdit: () => void };

function PastPrescription({ prescription, onEdit }: PastPrescriptionProps) {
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
        <button
          type="button"
          className="button-quiet ml-auto"
          aria-label={`Edit prescription from ${date}`}
          onClick={onEdit}
        >
          Edit
        </button>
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
