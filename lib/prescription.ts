import { z } from "zod";

export const EYES = ["OD", "OS"] as const;
export type Eye = (typeof EYES)[number];

/** What the form holds: every field is the text as typed. */
export type EyeValues = {
  sph: string;
  cyl: string;
  axis: string;
  add: string;
  pd: string;
  prismH: string;
  baseH: string;
  prismV: string;
  baseV: string;
  va: string;
};

export type FormValues = {
  submissionId: string;
  fullName: string;
  phone: string;
  email: string;
  examDate: string;
  pdMode: "total" | "each";
  pdTotal: string;
  vertexDistance: string;
  notes: string;
  OD: EyeValues;
  OS: EyeValues;
};

/** Messages keyed by field path, such as "phone" or "OD.sph". */
export type FieldErrors = Record<string, string>;

export const emptyEye: EyeValues = {
  sph: "",
  cyl: "",
  axis: "",
  add: "",
  pd: "",
  prismH: "",
  baseH: "",
  prismV: "",
  baseV: "",
  va: "",
};

/** Read a typed number. Accepts a real minus sign and "plano" / "PL" for zero. */
export function parseNumber(text: string): number | null {
  const value = text.trim().replace("\u2212", "-");
  if (/^pl(ano)?$/i.test(value)) return 0;
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(value)) return null;
  return Number(value);
}

/** Write a power the way a prescription does: +1.25, -0.50, 0.00. */
export function formatPower(value: number): string {
  const text = Math.abs(value).toFixed(2);
  if (Number(text) === 0) return "0.00";
  return (value < 0 ? "-" : "+") + text;
}

type NumberRule = {
  min: number;
  max: number;
  decimals: number;
  step?: number;
  /** SPH and CYL must state + or -, because a forgotten minus changes the lens. */
  signed?: boolean;
};

const RULES = {
  sph: { min: -30, max: 30, decimals: 2, step: 0.25, signed: true },
  cyl: { min: -10, max: 10, decimals: 2, step: 0.25, signed: true },
  axis: { min: 1, max: 180, decimals: 0, step: 1 },
  add: { min: 0.25, max: 4, decimals: 2, step: 0.25 },
  pd: { min: 20, max: 45, decimals: 1 },
  pdTotal: { min: 40, max: 85, decimals: 1 },
  vertexDistance: { min: 5, max: 25, decimals: 1 },
  prism: { min: 0.01, max: 20, decimals: 2 },
} satisfies Record<string, NumberRule>;

/** Optional number, kept as exact decimal text so no float reaches the database. */
function decimal(rule: NumberRule) {
  return z
    .string()
    .max(20, "Too long")
    .transform((text, ctx): string | null => {
      if (text.trim() === "") return null;
      const fail = (message: string) => {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      };

      const value = parseNumber(text);
      if (value === null) return fail("Enter a number");
      if (rule.signed && value !== 0 && !/^\s*[+\-\u2212]/.test(text)) {
        return fail("Add + or \u2212");
      }
      if (value < rule.min || value > rule.max) {
        const show = rule.signed ? formatPower : String;
        return fail(`Use ${show(rule.min)} to ${show(rule.max)}`);
      }
      if (rule.step && !Number.isInteger(value / rule.step)) {
        return fail(rule.step === 1 ? "Use a whole number" : `Use ${rule.step} steps`);
      }
      const fixed = value.toFixed(rule.decimals);
      if (Number(fixed) !== value) {
        return fail(`Use up to ${rule.decimals} decimal${rule.decimals === 1 ? "" : "s"}`);
      }
      return Number(fixed) === 0 ? (0).toFixed(rule.decimals) : fixed;
    });
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer`)
    .transform((text) => text || null);

const eyeSchema = z
  .object({
    sph: decimal(RULES.sph),
    cyl: decimal(RULES.cyl),
    axis: decimal(RULES.axis),
    add: decimal(RULES.add),
    pd: decimal(RULES.pd),
    prismH: decimal(RULES.prism),
    baseH: z.enum(["", "in", "out"]),
    prismV: decimal(RULES.prism),
    baseV: z.enum(["", "up", "down"]),
    va: optionalText(20),
  })
  .transform((eye, ctx) => {
    // A blank eye means "not recorded". It must never turn into a plano lens.
    if (Object.values(eye).every((value) => !value)) return null;

    const issue = (path: keyof EyeValues, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });

    const hasCylinder = eye.cyl !== null && Number(eye.cyl) !== 0;
    if (eye.sph === null) issue("sph", "Required, 0.00 if plano");
    if (hasCylinder && eye.axis === null) issue("axis", "Needed with CYL");
    if (!hasCylinder && eye.axis !== null) issue("cyl", "Needed with AXIS");
    if (eye.prismH !== null && !eye.baseH) issue("baseH", "Choose a base");
    if (eye.prismH === null && eye.baseH) issue("prismH", "Enter the prism");
    if (eye.prismV !== null && !eye.baseV) issue("baseV", "Choose a base");
    if (eye.prismV === null && eye.baseV) issue("prismV", "Enter the prism");

    return {
      ...eye,
      sph: eye.sph ?? "0.00", // Unreachable when null: the issue above rejects it.
      axis: eye.axis === null ? null : Number(eye.axis),
      baseH: eye.baseH || null,
      baseV: eye.baseV || null,
    };
  });

/** The latest calendar date anywhere, so a UTC server accepts "today" in Asia. */
function latestToday() {
  return new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);
}

const phoneSchema = z
  .string()
  .max(40, "Too long")
  .transform((phone) => phone.replace(/[\s().-]/g, ""))
  // Typing over the "+91" leaves a bare Indian mobile number, so put it back.
  .transform((phone) => (/^[6-9]\d{9}$/.test(phone) ? `+91${phone}` : phone))
  .pipe(
    z
      .string()
      .regex(/^\+[1-9]\d{6,14}$/, "Enter the full number with country code")
      .refine((phone) => !phone.startsWith("+91") || /^\+91[6-9]\d{9}$/.test(phone), {
        message: "Indian mobile numbers have 10 digits",
      }),
  );

/** Check a phone number and put it in the form the database stores. */
export function validatePhone(
  input: unknown,
): { ok: true; phone: string } | { ok: false; error: string } {
  const result = phoneSchema.safeParse(input);
  return result.success
    ? { ok: true, phone: result.data }
    : { ok: false, error: result.error.issues[0].message };
}

const customerFields = {
  fullName: z
    .string()
    .transform((name) => name.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, "Enter a name").max(120, "Use 120 characters or fewer")),
  phone: phoneSchema,
  email: z
    .string()
    .trim()
    .max(254, "Too long")
    .refine((email) => email === "" || z.email().safeParse(email).success, {
      message: "Check the email address",
    })
    .transform((email) => email || null),
};

const customerSchema = z.object(customerFields);

const formSchema = z
  .object({
    submissionId: z.uuid(),
    ...customerFields,
    examDate: z.iso
      .date("Enter the exam date")
      .refine((date) => date >= "1900-01-01", "Check the year")
      .refine((date) => date <= latestToday(), "Can't be in the future"),
    pdMode: z.enum(["total", "each"]),
    pdTotal: decimal(RULES.pdTotal),
    vertexDistance: decimal(RULES.vertexDistance),
    notes: optionalText(1000),
    OD: eyeSchema,
    OS: eyeSchema,
  })
  .refine((form) => form.OD || form.OS, {
    path: ["OD", "sph"],
    message: "Enter at least one eye",
  });

export type Prescription = z.output<typeof formSchema>;

/** One eye's values, as validated and as stored. */
export type EyeReading = NonNullable<Prescription[Eye]>;

/** Drop the PD entry that is switched off, so a hidden field can't block saving. */
function dropUnusedPd(input: unknown): unknown {
  if (typeof input !== "object" || input === null) return input;
  const form = input as FormValues;
  if (form.pdMode === "each") return { ...form, pdTotal: "" };
  return { ...form, OD: { ...form.OD, pd: "" }, OS: { ...form.OS, pd: "" } };
}

export function validate(
  input: unknown,
): { ok: true; data: Prescription } | { ok: false; errors: FieldErrors } {
  return check(formSchema, dropUnusedPd(input));
}

/** Check only the name, phone and email. */
export function validateCustomer(input: unknown) {
  return check(customerSchema, input);
}

function check<T>(
  schema: z.ZodType<T>,
  input: unknown,
): { ok: true; data: T } | { ok: false; errors: FieldErrors } {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data };

  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    errors[issue.path.join(".")] ??= issue.message;
  }
  return { ok: false, errors };
}
