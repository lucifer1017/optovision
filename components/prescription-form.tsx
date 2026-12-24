"use client";

import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { findNamesOnPhone, savePrescription, updatePrescription } from "@/app/actions";
import {
  EYES,
  emptyEye,
  formatPower,
  parseNumber,
  validate,
  validatePhone,
  type Eye,
  type EyeReading,
  type EyeValues,
  type FieldErrors,
  type FormValues,
  type Prescription,
} from "@/lib/prescription";
import type { StoredPrescription } from "@/lib/records";
import { EYE_NAME, EyeReadingView } from "./eye-reading";
import { Field, PowerInput, errorProps } from "./power-input";
import { Spectacles, VIEW_BOX, type LensState } from "./spectacles";

const STEPS = ["Customer", "Prescription", "Review"] as const;
const CUSTOMER_FIELDS = ["fullName", "phone", "email"];
const DETAIL_FIELDS = /^(vertexDistance|notes|O[DS]\.(va|prism|base).*)$/;

/** A random UUID that also works over plain http, unlike crypto.randomUUID. */
function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

/** Review focuses its heading, not Save, so a held Enter key can't save unread. */
function focusOnMount(element: HTMLElement | null) {
  element?.focus();
}

function localToday() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** What the form opens with: a stored customer, or just the number searched for. */
export type FormStart = {
  phone?: string;
  customer?: { fullName: string; phone: string; email: string | null };
  /** Change this stored prescription instead of adding one. Needs its customer. */
  editing?: StoredPrescription;
};

/** Matches how the database tells customers apart: phone plus name, in any case. */
function identity(fullName: string, phone: string) {
  return `${phone} ${fullName.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

/** Put a stored eye back into the text the form edits. */
function eyeText(eye?: EyeReading): EyeValues {
  if (!eye) return emptyEye;
  const power = (value: string | null) => (value === null ? "" : formatPower(Number(value)));
  return {
    sph: power(eye.sph),
    cyl: power(eye.cyl),
    axis: String(eye.axis ?? ""),
    add: power(eye.add),
    pd: eye.pd ?? "",
    prismH: eye.prismH ?? "",
    baseH: eye.baseH ?? "",
    prismV: eye.prismV ?? "",
    baseV: eye.baseV ?? "",
    va: eye.va ?? "",
  };
}

function hasDetails(stored?: StoredPrescription) {
  if (!stored) return false;
  const inEye = EYES.some((eye) => stored[eye]?.va || stored[eye]?.prismH || stored[eye]?.prismV);
  return !!(stored.vertexDistance || stored.notes || inEye);
}

function newForm({ phone, customer, editing }: FormStart = {}): FormValues {
  return {
    submissionId: newId(),
    fullName: customer?.fullName ?? "",
    phone: customer?.phone ?? phone ?? "+91 ",
    email: customer?.email ?? "",
    examDate: editing?.examDate ?? localToday(),
    pdMode: editing?.OD?.pd || editing?.OS?.pd ? "each" : "total",
    pdTotal: editing?.pdTotal ?? "",
    vertexDistance: editing?.vertexDistance ?? "",
    notes: editing?.notes ?? "",
    OD: eyeText(editing?.OD),
    OS: eyeText(editing?.OS),
  };
}

function lensState(values: FormValues, eye: Eye): LensState {
  const { sph, cyl, axis, pd } = values[eye];
  const axisValue = parseNumber(axis);
  const hasAxis = !!parseNumber(cyl) && axisValue !== null && axisValue >= 1 && axisValue <= 180;
  const total = parseNumber(values.pdTotal);
  const own = values.pdMode === "each" ? parseNumber(pd) : total && total / 2;
  // 31.5 mm per eye is the resting position. Ignore half-typed numbers.
  const shift = own && own >= 20 && own <= 45 ? (own - 31.5) * 3 : 0;
  return {
    sph: parseNumber(sph) ?? 0,
    axis: hasAxis ? axisValue : null,
    shift: Math.min(30, Math.max(-24, shift)),
  };
}

/** Strongest power in either meridian; vertex distance matters from about 5 D. */
function needsVertex(values: FormValues) {
  return EYES.some((eye) => {
    const sph = parseNumber(values[eye].sph) ?? 0;
    const cyl = parseNumber(values[eye].cyl) ?? 0;
    return Math.max(Math.abs(sph), Math.abs(sph + cyl)) >= 5;
  });
}

type PrescriptionFormProps = {
  start: FormStart;
  onHome: () => void;
  /** Show the customers on this number. */
  onFind: (phone: string) => void;
};

export function PrescriptionForm({ start, onHome, onFind }: PrescriptionFormProps) {
  const { editing } = start;
  const [values, setValues] = useState(() => newForm(start));
  const [errors, setErrors] = useState<FieldErrors>({});
  /** Counts failed checks, so each one moves focus once. */
  const [checks, setChecks] = useState(0);
  const [step, setStep] = useState(start.customer ? 1 : 0);
  /** The customer already checked against the database, so Continue asks once. */
  const [confirmed, setConfirmed] = useState(() =>
    start.customer
      ? { id: identity(start.customer.fullName, start.customer.phone), existing: true }
      : null,
  );
  /** Other names on this phone number, shown as a warning. */
  const [sharing, setSharing] = useState<string[]>([]);
  const [checkFailed, setCheckFailed] = useState(false);
  const [checking, startChecking] = useTransition();
  const [active, setActive] = useState<Eye | null>(null);
  const [details, setDetails] = useState(() => hasDetails(editing));
  const [reviewed, setReviewed] = useState<Prescription | null>(null);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, startSaving] = useTransition();
  const root = useRef<HTMLElement>(null);
  const inFlight = useRef(false);

  // After a failed check, move focus to the first problem. If that is on another
  // step, it appears once the current step has faded out.
  useEffect(() => {
    if (checks === 0) return;
    const focusFirst = () => {
      const field = root.current?.querySelector<HTMLElement>("[aria-invalid='true']");
      field?.focus();
      return !!field;
    };
    if (focusFirst()) return;
    const timer = setTimeout(focusFirst, 300);
    return () => clearTimeout(timer);
  }, [checks]);

  /** Change some values and clear errors whose path starts with `clear`. */
  function update(change: Partial<FormValues>, clear: string) {
    setValues((current) => ({
      ...current,
      ...change,
      // A failed save may still have reached the database. An edited form is a
      // new submission, so the correction can't be mistaken for a repeat.
      submissionId: failed ? newId() : current.submissionId,
    }));
    setFailed(false);
    setSharing([]);
    setCheckFailed(false);
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([path]) => !path.startsWith(clear))),
    );
  }

  function updateEye(eye: Eye, field: keyof EyeValues, value: string) {
    update({ [eye]: { ...values[eye], [field]: value } }, `${eye}.${field}`);
  }

  function showErrors(found: FieldErrors) {
    const paths = Object.keys(found);
    if (paths.some((path) => DETAIL_FIELDS.test(path))) setDetails(true);
    setStep(paths.some((path) => CUSTOMER_FIELDS.includes(path)) ? 0 : 1);
    setErrors(found);
    setChecks((count) => count + 1);
  }

  function confirmCustomer(id: string, existing: boolean) {
    setConfirmed({ id, existing });
    setSharing([]);
    setStep(1);
  }

  /** Families share phones, so a used number is allowed, but never by accident. */
  function checkCustomer() {
    const result = validatePhone(values.phone);
    if (!result.ok || checking) return;
    const { phone } = result;
    const id = identity(values.fullName, phone);
    if (confirmed?.id === id) return setStep(1);
    if (sharing.length > 0) return confirmCustomer(id, false);

    setCheckFailed(false);
    startChecking(async () => {
      try {
        const response = await findNamesOnPhone(phone);
        if (response.status === "failed") return setCheckFailed(true);
        const existing = response.names.some((name) => identity(name, phone) === id);
        if (existing || response.names.length === 0) confirmCustomer(id, existing);
        else setSharing(response.names);
      } catch {
        setCheckFailed(true); // The server could not be reached.
      }
    });
  }

  function chooseExisting(fullName: string) {
    const result = validatePhone(values.phone);
    if (!result.ok) return;
    update({ fullName }, "fullName");
    confirmCustomer(identity(fullName, result.phone), true);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const result = validate(values);

    if (step === 0) {
      const found = result.ok
        ? []
        : Object.entries(result.errors).filter(([path]) => CUSTOMER_FIELDS.includes(path));
      if (found.length > 0) return showErrors(Object.fromEntries(found));
      setErrors({});
      return checkCustomer();
    }

    if (!result.ok) return showErrors(result.errors);
    if (step === 1) {
      setErrors({});
      setReviewed(result.data);
      return setStep(2);
    }

    if (inFlight.current) return;
    inFlight.current = true;
    setFailed(false);
    startSaving(async () => {
      try {
        const response = editing
          ? await updatePrescription(editing.id, values)
          : await savePrescription(values);
        if (response.status === "saved") setSaved(true);
        else if (response.status === "invalid") showErrors(response.errors);
        else setFailed(true);
      } catch {
        setFailed(true); // The server could not be reached.
      } finally {
        inFlight.current = false;
      }
    });
  }

  function startAgain() {
    setValues(newForm());
    setConfirmed(null);
    setErrors({});
    setReviewed(null);
    setDetails(false);
    setActive(null);
    setStep(0);
    setSaved(false);
  }

  const view = saved ? "saved" : STEPS[step];
  const submitLabel =
    step === 2
      ? saving
        ? "Saving"
        : editing
          ? "Save changes"
          : "Save prescription"
      : step === 0 && sharing.length > 0
        ? "Add as new customer"
        : checking
          ? "Checking"
          : "Continue";

  return (
    <m.main
      ref={root}
      className="mx-auto w-full max-w-3xl px-5 pb-16 [grid-area:1/1] sm:px-8"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, delay: 0.3, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {/* Stays in view while typing, where the screen is tall enough. */}
      <figure className="z-10 -mx-2 bg-background px-2 pt-6 pb-3 tall:sticky tall:top-0">
        <m.svg
          viewBox={VIEW_BOX}
          className="mx-auto w-full max-w-72 overflow-visible sm:max-w-sm"
          aria-hidden="true"
          initial={false}
          animate={{ filter: saving ? "blur(7px)" : "blur(0px)" }}
          transition={{ duration: saving ? 0.5 : 0.25 }}
        >
          <Spectacles
            active={active}
            lenses={{ OD: lensState(values, "OD"), OS: lensState(values, "OS") }}
          />
        </m.svg>
        <figcaption className="mx-auto mt-2 flex max-w-72 justify-between px-6 text-xs text-muted sm:max-w-sm">
          <span>Right, OD</span>
          <span>Illustration only</span>
          <span>Left, OS</span>
        </figcaption>
      </figure>

      <AnimatePresence
        mode="wait"
        initial={false}
        onExitComplete={() => window.scrollTo({ top: 0, behavior: "instant" })}
      >
        <m.div
          key={view}
          className="mt-6"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18 }}
        >
          {saved ? (
            <section className="flex flex-col items-center gap-8 text-center" role="status">
              <h1 className="text-5xl font-light tracking-tight sm:text-6xl">Saved</h1>
              {!editing && (
                <button type="button" className="button-primary" autoFocus onClick={startAgain}>
                  New customer
                </button>
              )}
              <button
                type="button"
                className={editing ? "button-primary" : "button-quiet"}
                autoFocus={!!editing}
                onClick={() => onFind(values.phone)}
              >
                View customer
              </button>
              <button type="button" className="button-quiet" onClick={onHome}>
                Home
              </button>
            </section>
          ) : (
            <form onSubmit={onSubmit} noValidate>
              <header className="mb-8 flex items-end justify-between gap-4">
                <h1
                  ref={step === 2 ? focusOnMount : undefined}
                  tabIndex={-1}
                  className="text-4xl font-light tracking-tight outline-none sm:text-5xl"
                >
                  {STEPS[step]}
                </h1>
                <p className="pb-1 text-sm text-muted tabular-nums">
                  {editing ? `Step ${step} of 2` : `Step ${step + 1} of ${STEPS.length}`}
                </p>
              </header>

              {step === 0 && (
                <CustomerStep values={values} errors={errors} update={update} locked={checking} />
              )}
              {step === 0 && sharing.length > 0 && (
                <SharedNumber names={sharing} onChoose={chooseExisting} />
              )}
              {step > 0 && confirmed?.existing && (
                <p className="mb-6 text-sm break-words text-coat-green">
                  {editing ? "Editing a prescription for" : "Adding to the existing record for"}{" "}
                  {values.fullName}.
                </p>
              )}
              {step === 1 && (
                <PrescriptionStep
                  values={values}
                  errors={errors}
                  update={update}
                  updateEye={updateEye}
                  onActive={setActive}
                  details={details}
                  onDetails={setDetails}
                />
              )}
              {step === 2 && reviewed && <Review data={reviewed} />}

              <p role="alert" className="min-h-6 pt-4 text-sm text-danger">
                {checkFailed && "Couldn't check this number. Try again."}
                {failed && "Couldn't confirm the save. Your entries are still here, so try again."}
              </p>
              <footer className="mt-4 flex items-center justify-between">
                {step > 0 ? (
                  <button
                    type="button"
                    className="button-quiet"
                    disabled={saving}
                    onClick={() => {
                      if (editing && step === 1) return onFind(values.phone);
                      setErrors({});
                      setStep(step - 1);
                    }}
                  >
                    {editing && step === 1 ? "Cancel" : "Back"}
                  </button>
                ) : (
                  <button type="button" className="button-quiet" onClick={onHome}>
                    Home
                  </button>
                )}
                <button type="submit" className="button-primary" disabled={saving || checking}>
                  {submitLabel}
                </button>
              </footer>
            </form>
          )}
        </m.div>
      </AnimatePresence>
    </m.main>
  );
}

type StepProps = {
  values: FormValues;
  errors: FieldErrors;
  update: (change: Partial<FormValues>, clear: string) => void;
};

/** Takes focus when it appears, so a held Enter key can't dismiss it unread. */
function SharedNumber({ names, onChoose }: { names: string[]; onChoose: (name: string) => void }) {
  return (
    <section
      ref={focusOnMount}
      tabIndex={-1}
      role="alert"
      className="mt-4 border-l border-coat-green pl-5 outline-none"
    >
      <p>This number is already in use. Is this one of these customers?</p>
      <ul className="mt-3 flex flex-wrap gap-3">
        {names.map((name) => (
          <li key={name}>
            <button
              type="button"
              className="button-outline max-w-full break-words"
              onClick={() => onChoose(name)}
            >
              {name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CustomerStep({ values, errors, update, locked }: StepProps & { locked: boolean }) {
  return (
    <div className="grid gap-x-10 gap-y-3 sm:grid-cols-2">
      <Field id="fullName" label="Full name" error={errors.fullName} className="sm:col-span-2">
        <input
          {...errorProps("fullName", errors.fullName)}
          className="field text-2xl"
          autoFocus
          autoComplete="off"
          readOnly={locked}
          value={values.fullName}
          onChange={(event) => update({ fullName: event.target.value }, "fullName")}
        />
      </Field>
      <Field id="phone" label="Phone" error={errors.phone}>
        <input
          {...errorProps("phone", errors.phone)}
          className="field tabular-nums"
          type="tel"
          autoComplete="off"
          readOnly={locked}
          value={values.phone}
          onChange={(event) => update({ phone: event.target.value }, "phone")}
        />
      </Field>
      <Field id="email" label="Email (optional)" error={errors.email}>
        <input
          {...errorProps("email", errors.email)}
          className="field"
          type="email"
          autoComplete="off"
          readOnly={locked}
          value={values.email}
          onChange={(event) => update({ email: event.target.value }, "email")}
        />
      </Field>
    </div>
  );
}

type PrescriptionStepProps = StepProps & {
  updateEye: (eye: Eye, field: keyof EyeValues, value: string) => void;
  onActive: (eye: Eye | null) => void;
  details: boolean;
  onDetails: (open: boolean) => void;
};

function PrescriptionStep({
  values,
  errors,
  update,
  updateEye,
  onActive,
  details,
  onDetails,
}: PrescriptionStepProps) {
  const each = values.pdMode === "each";

  const plain = (id: string, value: string, onChange: (value: string) => void) => (
    <input
      {...errorProps(id, errors[id])}
      className="field font-mono text-2xl tabular-nums"
      autoComplete="off"
      maxLength={20}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );

  const power = (eye: Eye, field: "sph" | "cyl" | "axis" | "add", label: string) => {
    const id = `${eye}.${field}`;
    return (
      <Field id={id} label={label} error={errors[id]}>
        <PowerInput
          id={id}
          kind={field === "axis" || field === "add" ? field : "signed"}
          autoFocus={id === "OD.sph"}
          value={values[eye][field]}
          error={errors[id]}
          onChange={(value) => updateEye(eye, field, value)}
        />
      </Field>
    );
  };

  const prism = (eye: Eye, field: "prismH" | "prismV", base: "baseH" | "baseV") => {
    const options = base === "baseH" ? ["in", "out"] : ["up", "down"];
    const direction = base === "baseH" ? "Horizontal" : "Vertical";
    const id = `${eye}.${base}`;
    return (
      <>
        <Field id={`${eye}.${field}`} label={`${direction} prism`} error={errors[`${eye}.${field}`]}>
          {plain(`${eye}.${field}`, values[eye][field], (value) => updateEye(eye, field, value))}
        </Field>
        <Field id={id} label="Base" error={errors[id]}>
          <select
            {...errorProps(id, errors[id])}
            className="field [&>option]:bg-background"
            value={values[eye][base]}
            onChange={(event) => updateEye(eye, base, event.target.value)}
          >
            <option value="">None</option>
            {options.map((option) => (
              <option key={option} value={option}>
                {option[0].toUpperCase() + option.slice(1)}
              </option>
            ))}
          </select>
        </Field>
      </>
    );
  };

  /** Groups one eye's fields and lights up its lens while any has focus. */
  const eyeGroup = (eye: Eye, columns: string, children: React.ReactNode) => (
    <fieldset
      key={eye}
      className="border-t border-line pt-5"
      onFocus={() => onActive(eye)}
      onBlur={() => onActive(null)}
    >
      <legend className="sr-only">
        {EYE_NAME[eye]}, {eye}
      </legend>
      <p aria-hidden="true" className="mb-3">
        {EYE_NAME[eye]} <span className="text-muted">{eye}</span>
      </p>
      <div className={`grid grid-cols-2 gap-x-6 gap-y-1 ${columns}`}>{children}</div>
    </fieldset>
  );

  return (
    <div className="grid gap-5">
      <Field id="examDate" label="Exam date" error={errors.examDate} className="max-w-52">
        <input
          {...errorProps("examDate", errors.examDate)}
          className="field"
          type="date"
          max={localToday()}
          value={values.examDate}
          onChange={(event) => update({ examDate: event.target.value }, "examDate")}
        />
      </Field>

      {EYES.map((eye) =>
        eyeGroup(
          eye,
          each ? "sm:grid-cols-5" : "sm:grid-cols-4",
          <>
            {power(eye, "sph", "SPH")}
            {power(eye, "cyl", "CYL")}
            {power(eye, "axis", "AXIS")}
            {power(eye, "add", "ADD")}
            {each && (
              <Field id={`${eye}.pd`} label="PD, mm" error={errors[`${eye}.pd`]}>
                {plain(`${eye}.pd`, values[eye].pd, (value) => updateEye(eye, "pd", value))}
              </Field>
            )}
          </>,
        ),
      )}

      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-4 border-t border-line pt-5">
        <div className="flex items-start gap-6">
          {!each && (
            <Field id="pdTotal" label="PD, mm" error={errors.pdTotal} className="w-28">
              {plain("pdTotal", values.pdTotal, (pdTotal) => update({ pdTotal }, "pdTotal"))}
            </Field>
          )}
          <label className="flex cursor-pointer items-center gap-2 pt-1 text-sm text-muted">
            <input
              type="checkbox"
              className="size-4 accent-coat-green"
              checked={each}
              onChange={(event) =>
                update({ pdMode: event.target.checked ? "each" : "total" }, "pdTotal")
              }
            />
            Separate PD for each eye
          </label>
        </div>
        <button
          type="button"
          className="button-quiet text-sm"
          onClick={() => {
            // Only the powers. Acuity, prism and PD belong to one eye.
            const { sph, cyl, axis, add } = values.OD;
            update({ OS: { ...values.OS, sph, cyl, axis, add } }, "OS.");
          }}
        >
          Copy right to left
        </button>
      </div>

      {needsVertex(values) && !values.vertexDistance && (
        <p className="text-sm text-coat-green" role="status">
          Power is 5.00 or stronger. Record the vertex distance under More details.
        </p>
      )}

      <button
        type="button"
        className="button-quiet justify-self-start text-sm"
        aria-expanded={details}
        onClick={() => onDetails(!details)}
      >
        {details ? "Fewer details" : "More details"}
      </button>

      {details && (
        <m.div
          className="grid gap-5"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          {EYES.map((eye) =>
            eyeGroup(
              eye,
              "sm:grid-cols-5",
              <>
                <Field id={`${eye}.va`} label="Visual acuity" error={errors[`${eye}.va`]}>
                  {plain(`${eye}.va`, values[eye].va, (value) => updateEye(eye, "va", value))}
                </Field>
                <span className="sm:hidden" />
                {prism(eye, "prismH", "baseH")}
                {prism(eye, "prismV", "baseV")}
              </>,
            ),
          )}
          <div className="grid gap-x-6 gap-y-1 border-t border-line pt-5 sm:grid-cols-[10rem_1fr]">
            <Field id="vertexDistance" label="Vertex distance, mm" error={errors.vertexDistance}>
              {plain("vertexDistance", values.vertexDistance, (vertexDistance) =>
                update({ vertexDistance }, "vertexDistance"),
              )}
            </Field>
            <Field id="notes" label="Notes" error={errors.notes}>
              <textarea
                {...errorProps("notes", errors.notes)}
                className="field field-sizing-content"
                rows={1}
                maxLength={1000}
                value={values.notes}
                onChange={(event) => update({ notes: event.target.value }, "notes")}
              />
            </Field>
          </div>
        </m.div>
      )}
    </div>
  );
}

function Review({ data }: { data: Prescription }) {
  const extras = [
    ["Phone", data.phone],
    ["Email", data.email],
    ["Exam date", data.examDate],
    ["PD", data.pdTotal && `${data.pdTotal} mm`],
    ["Vertex distance", data.vertexDistance && `${data.vertexDistance} mm`],
    ["Notes", data.notes],
  ].filter(([, value]) => value);

  return (
    <div className="grid gap-6">
      <h2 className="text-2xl break-words">{data.fullName}</h2>

      {EYES.map((eye) => (
        <div key={eye} className="border-t border-line pt-5">
          <EyeReadingView eye={eye} reading={data[eye]} />
        </div>
      ))}

      <dl className="grid gap-x-8 gap-y-2 border-t border-line pt-5 sm:grid-cols-[9rem_1fr]">
        {extras.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-sm text-muted sm:pt-0.5">{label}</dt>
            <dd className="mb-2 break-words whitespace-pre-wrap sm:mb-0">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
