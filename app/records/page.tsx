import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PrintButton } from "@/components/print-button";
import { EYES, formatPower, type EyeReading } from "@/lib/prescription";
import { loadCustomers, type CustomerRecord, type StoredPrescription } from "@/lib/records";

// The browser suggests the page title as the PDF's file name.
export const metadata: Metadata = {
  title: "Optovision customer records",
  robots: { index: false },
};

/** Every record laid out for paper. The browser's own print dialog makes the PDF. */
export default function RecordsPage() {
  return (
    <main className="min-h-svh bg-white text-neutral-900 scheme-light">
      <div className="mx-auto max-w-4xl px-6 py-10 print:max-w-none print:p-0">
        <Suspense fallback={<p>Loading records</p>}>
          <Records />
        </Suspense>
      </div>
    </main>
  );
}

const COLUMNS = [
  ["Exam date", "w-[21%]"],
  ["Eye", "w-[8%]"],
  ["SPH", "w-[10%]"],
  ["CYL", "w-[10%]"],
  ["AXIS", "w-[8%]"],
  ["ADD", "w-[9%]"],
  ["PD", "w-[8%]"],
  ["VA", "w-[10%]"],
  ["Prism", "w-[16%]"],
];

const longDate = (date: Date, timeZone: string) =>
  date.toLocaleDateString("en-IN", { dateStyle: "long", timeZone });

async function Records() {
  await connection();
  const customers = await loadCustomers();

  return (
    <>
      <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-light tracking-tight">Optovision customer records</h1>
          <p className="mt-1 text-sm text-neutral-600">
            {customers.length} {customers.length === 1 ? "customer" : "customers"},{" "}
            {longDate(new Date(), "Asia/Kolkata")}
          </p>
        </div>
        <div className="print:hidden">
          <PrintButton />
        </div>
      </header>
      {customers.map((customer) => (
        <Customer key={customer.id} customer={customer} />
      ))}
    </>
  );
}

function Customer({ customer }: { customer: CustomerRecord }) {
  return (
    <section className="mb-10">
      <div className="break-inside-avoid break-after-avoid">
        <h2 className="text-xl font-medium break-words">{customer.fullName}</h2>
        <p className="mb-3 text-sm break-all text-neutral-600">
          {[customer.phone, customer.email].filter(Boolean).join(" · ")}
        </p>
      </div>
      {customer.prescriptions.length === 0 ? (
        <p className="text-sm text-neutral-600">No prescriptions.</p>
      ) : (
        <div className="overflow-x-auto print:overflow-visible print:[&>table]:min-w-0">
          <table className="w-full min-w-2xl table-fixed border-collapse text-left text-sm tabular-nums">
            <thead className="border-b border-neutral-400 text-xs text-neutral-600">
              <tr>
                {COLUMNS.map(([name, width]) => (
                  <th key={name} scope="col" className={`${width} py-1.5 pr-3 font-medium`}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            {customer.prescriptions.map((prescription) => (
              <Test key={prescription.id} prescription={prescription} />
            ))}
          </table>
        </div>
      )}
    </section>
  );
}

function Test({ prescription }: { prescription: StoredPrescription }) {
  const { examDate, pdTotal, vertexDistance, notes } = prescription;
  const extras = [
    pdTotal && `PD ${pdTotal} mm`,
    vertexDistance && `Vertex distance ${vertexDistance} mm`,
    notes,
  ].filter(Boolean);

  return (
    <tbody className="break-inside-avoid border-b border-neutral-300">
      {EYES.map((eye) => (
        <tr key={eye}>
          <td className="py-1.5 pr-3 whitespace-nowrap">
            {eye === "OD" && longDate(new Date(examDate), "UTC")}
          </td>
          <td className="py-1.5 pr-3">{eye === "OD" ? "Right" : "Left"}</td>
          <Reading reading={prescription[eye]} />
        </tr>
      ))}
      {extras.length > 0 && (
        <tr>
          <td />
          <td colSpan={8} className="pb-2 break-words whitespace-pre-wrap text-neutral-600">
            {extras.join(" · ")}
          </td>
        </tr>
      )}
    </tbody>
  );
}

function Reading({ reading }: { reading?: EyeReading }) {
  if (!reading) {
    return (
      <td colSpan={7} className="text-neutral-600">
        Not recorded
      </td>
    );
  }
  const power = (value: string | null) => value && formatPower(Number(value));
  const prism = [
    reading.prismH && `${reading.prismH} ${reading.baseH}`,
    reading.prismV && `${reading.prismV} ${reading.baseV}`,
  ];
  const values = [
    power(reading.sph),
    power(reading.cyl),
    reading.axis,
    power(reading.add),
    reading.pd,
    reading.va,
    prism.filter(Boolean).join(", "),
  ];
  return values.map((value, index) => (
    <td key={index} className="pr-3 break-words">
      {value}
    </td>
  ));
}
