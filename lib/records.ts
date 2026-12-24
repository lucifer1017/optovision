import "server-only";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "./db";
import type { Eye, EyeReading } from "./prescription";
import { customers, prescriptionEyes, prescriptions } from "./schema";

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

/** Customers in name order with their prescriptions: everyone, or everyone on one phone. */
export async function loadCustomers(phone?: string): Promise<CustomerRecord[]> {
  const db = getDb();
  const onPhone = phone === undefined ? undefined : eq(customers.phone, phone);
  const customerIds = db.select({ id: customers.id }).from(customers).where(onPhone);
  const prescriptionIds = db
    .select({ id: prescriptions.id })
    .from(prescriptions)
    .where(inArray(prescriptions.customerId, customerIds));

  const [people, tests, eyes] = await Promise.all([
    db
      .select({
        id: customers.id,
        fullName: customers.fullName,
        phone: customers.phone,
        email: customers.email,
      })
      .from(customers)
      .where(onPhone)
      .orderBy(asc(customers.nameKey), asc(customers.phone)),
    db
      .select({
        id: prescriptions.id,
        customerId: prescriptions.customerId,
        examDate: prescriptions.examDate,
        pdTotal: prescriptions.pdTotal,
        vertexDistance: prescriptions.vertexDistance,
        notes: prescriptions.notes,
      })
      .from(prescriptions)
      .where(inArray(prescriptions.customerId, customerIds))
      .orderBy(desc(prescriptions.examDate), desc(prescriptions.createdAt)),
    db
      .select()
      .from(prescriptionEyes)
      .where(inArray(prescriptionEyes.prescriptionId, prescriptionIds)),
  ]);

  const readings = new Map<string, Partial<Record<Eye, EyeReading>>>();
  for (const { prescriptionId, eye, addPower, visualAcuity, ...rest } of eyes) {
    const reading = { ...rest, add: addPower, va: visualAcuity };
    readings.set(prescriptionId, { ...readings.get(prescriptionId), [eye]: reading });
  }

  const byCustomer = new Map<string, StoredPrescription[]>();
  for (const { customerId, ...test } of tests) {
    const list = byCustomer.get(customerId) ?? [];
    list.push({ ...test, ...readings.get(test.id) });
    byCustomer.set(customerId, list);
  }

  return people.map((person) => ({ ...person, prescriptions: byCustomer.get(person.id) ?? [] }));
}
