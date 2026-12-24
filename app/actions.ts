"use server";

import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { describeDbError, getDb } from "@/lib/db";
import {
  EYES,
  validate,
  validatePhone,
  type Eye,
  type EyeReading,
  type FieldErrors,
} from "@/lib/prescription";
import { customers, prescriptionEyes, prescriptions } from "@/lib/schema";

export type SaveResult =
  | { status: "saved" }
  | { status: "invalid"; errors: FieldErrors }
  | { status: "failed" };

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

      const rows = EYES.flatMap((eye) => {
        const values = form[eye];
        if (!values) return [];
        const { add, va, ...rest } = values;
        return [
          { ...rest, eye, prescriptionId: prescription.id, addPower: add, visualAcuity: va },
        ];
      });
      await tx.insert(prescriptionEyes).values(rows);
    });
    return { status: "saved" };
  } catch (error) {
    console.error("Saving a prescription failed:", describeDbError(error));
    return { status: "failed" };
  }
}

export type StoredPrescription = {
  id: string;
  examDate: string;
  pdTotal: string | null;
  vertexDistance: string | null;
  notes: string | null;
} & Partial<Record<Eye, EyeReading>>;

export type CustomerRecord = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  /** Newest first. */
  prescriptions: StoredPrescription[];
};

export type LookupResult =
  | { status: "ok"; phone: string; customers: CustomerRecord[] }
  | { status: "invalid"; error: string }
  | { status: "failed" };

/**
 * Find everyone on a phone number, with their prescriptions.
 *
 * WARNING: this returns private health data and there is no sign-in. Restrict
 * access before the app is reachable by anyone but store staff.
 */
export async function findCustomers(input: unknown): Promise<LookupResult> {
  const result = validatePhone(input);
  if (!result.ok) return { status: "invalid", error: result.error };
  const { phone } = result;

  try {
    const db = getDb();
    const people = await db
      .select({
        id: customers.id,
        fullName: customers.fullName,
        phone: customers.phone,
        email: customers.email,
      })
      .from(customers)
      .where(eq(customers.phone, phone))
      .orderBy(asc(customers.nameKey));
    if (people.length === 0) return { status: "ok", phone, customers: [] };

    const personIds = people.map((person) => person.id);
    const tests = await db
      .select({
        id: prescriptions.id,
        customerId: prescriptions.customerId,
        examDate: prescriptions.examDate,
        pdTotal: prescriptions.pdTotal,
        vertexDistance: prescriptions.vertexDistance,
        notes: prescriptions.notes,
      })
      .from(prescriptions)
      .where(inArray(prescriptions.customerId, personIds))
      .orderBy(desc(prescriptions.examDate), desc(prescriptions.createdAt));

    const testIds = tests.map((test) => test.id);
    const eyes = await db
      .select()
      .from(prescriptionEyes)
      .where(inArray(prescriptionEyes.prescriptionId, testIds));

    const readings = new Map<string, Partial<Record<Eye, EyeReading>>>();
    for (const { prescriptionId, eye, addPower, visualAcuity, ...rest } of eyes) {
      const reading = { ...rest, add: addPower, va: visualAcuity };
      readings.set(prescriptionId, { ...readings.get(prescriptionId), [eye]: reading });
    }

    return {
      status: "ok",
      phone,
      customers: people.map((person) => ({
        ...person,
        prescriptions: tests
          .filter((test) => test.customerId === person.id)
          .map(({ id, examDate, pdTotal, vertexDistance, notes }) => ({
            id,
            examDate,
            pdTotal,
            vertexDistance,
            notes,
            ...readings.get(id),
          })),
      })),
    };
  } catch (error) {
    console.error("Finding customers failed:", describeDbError(error));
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
