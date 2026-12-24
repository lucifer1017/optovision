"use server";

import { sql } from "drizzle-orm";
import { describeDbError, getDb } from "@/lib/db";
import { EYES, validate, type FieldErrors } from "@/lib/prescription";
import { customers, prescriptionEyes, prescriptions } from "@/lib/schema";

export type SaveResult =
  | { status: "saved" }
  | { status: "invalid"; errors: FieldErrors }
  | { status: "failed" };

/**
 * Save a customer and one prescription together, or not at all.
 *
 * There is no sign-in, so this is reachable by anyone who can open the site.
 * It never returns stored data, or says whether a customer already existed.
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
