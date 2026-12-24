"use server";

import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { describeDbError, getDb, isUniqueViolation } from "@/lib/db";
import {
  EYES,
  validate,
  validateCustomer,
  validatePhone,
  type FieldErrors,
  type Prescription,
} from "@/lib/prescription";
import { loadCustomers, type CustomerRecord } from "@/lib/records";
import { customers, prescriptionEyes, prescriptions } from "@/lib/schema";

export type SaveResult =
  | { status: "saved" }
  | { status: "invalid"; errors: FieldErrors }
  | { status: "failed" };

function eyeRows(form: Prescription, prescriptionId: string) {
  return EYES.flatMap((eye) => {
    const values = form[eye];
    if (!values) return [];
    const { add, va, ...rest } = values;
    return [{ ...rest, eye, prescriptionId, addPower: add, visualAcuity: va }];
  });
}

/**
 * Save a customer and one prescription together, or not at all.
 *
 * There is no sign-in, so this is reachable by anyone who can open the site.
 */
export async function savePrescription(input: unknown): Promise<SaveResult> {
  const result = validate(input);
  if (!result.ok) return { status: "invalid", errors: result.errors };
  const form = result.data;

  try {
    await getDb().transaction(async (tx) => {
      const [customer] = await tx
        .insert(customers)
        .values({ fullName: form.fullName, phone: form.phone, email: form.email })
        .onConflictDoUpdate({
          target: [customers.phone, customers.nameKey],
          set: {
            email: sql`coalesce(excluded.email, ${customers.email})`,
            updatedAt: sql`now()`,
          },
        })
        .returning({ id: customers.id });

      const [prescription] = await tx
        .insert(prescriptions)
        .values({
          customerId: customer.id,
          submissionId: form.submissionId,
          examDate: form.examDate,
          pdTotal: form.pdTotal,
          vertexDistance: form.vertexDistance,
          notes: form.notes,
        })
        .onConflictDoNothing({ target: prescriptions.submissionId })
        .returning({ id: prescriptions.id });

      // This exact submission is already stored, for example after a double click.
      if (!prescription) return;

      await tx.insert(prescriptionEyes).values(eyeRows(form, prescription.id));
    });
    return { status: "saved" };
  } catch (error) {
    console.error("Saving a prescription failed:", describeDbError(error));
    return { status: "failed" };
  }
}

export type LookupResult =
  | { status: "ok"; phone: string; customers: CustomerRecord[] }
  | { status: "invalid"; error: string }
  | { status: "failed" };

/**
 * Find everyone on a phone number, with their prescriptions.
 *
 * There is no sign-in by choice, so whoever can open the app can read this.
 */
export async function findCustomers(input: unknown): Promise<LookupResult> {
  const result = validatePhone(input);
  if (!result.ok) return { status: "invalid", error: result.error };
  const { phone } = result;

  try {
    return { status: "ok", phone, customers: await loadCustomers(phone) };
  } catch (error) {
    console.error("Finding customers failed:", describeDbError(error));
    return { status: "failed" };
  }
}

export type UpdateCustomerResult =
  | { status: "saved"; phone: string }
  | { status: "invalid"; errors: FieldErrors }
  /** Others use the new number. Send allowShared to save anyway. */
  | { status: "shared"; names: string[] }
  | { status: "duplicate" }
  | { status: "failed" };

/** Correct a customer's name, phone or email. A blank email removes it. */
export async function updateCustomer(
  id: unknown,
  input: unknown,
  allowShared: unknown,
): Promise<UpdateCustomerResult> {
  const customerId = z.uuid().safeParse(id);
  if (!customerId.success) return { status: "failed" };
  const result = validateCustomer(input);
  if (!result.ok) return { status: "invalid", errors: result.errors };
  const { fullName, phone, email } = result.data;

  try {
    const db = getDb();
    const [current] = await db
      .select({ phone: customers.phone })
      .from(customers)
      .where(eq(customers.id, customerId.data));
    if (!current) return { status: "failed" };

    if (current.phone !== phone && allowShared !== true) {
      const others = await db
        .select({ fullName: customers.fullName })
        .from(customers)
        .where(and(eq(customers.phone, phone), ne(customers.id, customerId.data)))
        .orderBy(asc(customers.nameKey));
      const names = others.map((other) => other.fullName);
      if (names.some((name) => name.toLowerCase() === fullName.toLowerCase())) {
        return { status: "duplicate" };
      }
      if (names.length > 0) return { status: "shared", names };
    }

    await db
      .update(customers)
      .set({ fullName, phone, email, updatedAt: sql`now()` })
      .where(eq(customers.id, customerId.data));
    return { status: "saved", phone };
  } catch (error) {
    if (isUniqueViolation(error)) return { status: "duplicate" };
    console.error("Updating a customer failed:", describeDbError(error));
    return { status: "failed" };
  }
}

/** Correct a stored prescription. The customer it belongs to never changes here. */
export async function updatePrescription(id: unknown, input: unknown): Promise<SaveResult> {
  const prescriptionId = z.uuid().safeParse(id);
  if (!prescriptionId.success) return { status: "failed" };
  const result = validate(input);
  if (!result.ok) return { status: "invalid", errors: result.errors };
  const form = result.data;

  try {
    const found = await getDb().transaction(async (tx) => {
      const [prescription] = await tx
        .update(prescriptions)
        .set({
          examDate: form.examDate,
          pdTotal: form.pdTotal,
          vertexDistance: form.vertexDistance,
          notes: form.notes,
        })
        .where(eq(prescriptions.id, prescriptionId.data))
        .returning({ id: prescriptions.id });
      if (!prescription) return false;

      // Replace both eyes, so clearing one removes it.
      await tx.delete(prescriptionEyes).where(eq(prescriptionEyes.prescriptionId, prescription.id));
      await tx.insert(prescriptionEyes).values(eyeRows(form, prescription.id));
      return true;
    });
    return { status: found ? "saved" : "failed" };
  } catch (error) {
    console.error("Updating a prescription failed:", describeDbError(error));
    return { status: "failed" };
  }
}

/** The names already on a phone number, to warn before adding another. */
export async function findNamesOnPhone(
  input: unknown,
): Promise<{ status: "ok"; names: string[] } | { status: "failed" }> {
  const result = validatePhone(input);
  if (!result.ok) return { status: "failed" };

  try {
    const rows = await getDb()
      .select({ fullName: customers.fullName })
      .from(customers)
      .where(eq(customers.phone, result.phone))
      .orderBy(asc(customers.nameKey));
    return { status: "ok", names: rows.map((row) => row.fullName) };
  } catch (error) {
    console.error("Checking a phone number failed:", describeDbError(error));
    return { status: "failed" };
  }
}
