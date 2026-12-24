import { connection } from "next/server";
import writeExcelFile from "write-excel-file/node";
import { describeDbError } from "@/lib/db";
import type { EyeReading } from "@/lib/prescription";
import { loadCustomers } from "@/lib/records";

const HEADER = { fontWeight: "bold", backgroundColor: "#e8e6df", wrap: true } as const;
const TOP = { alignVertical: "top" } as const;

const header = (names: string[]) => names.map((value) => ({ value, ...HEADER }));
const text = (value: string | null | undefined, wrap = false) =>
  value ? { type: String, value, format: "@", wrap, ...TOP } : null;
const number = (value: string | number | null | undefined, format: string) =>
  value === null || value === undefined ? null : { type: Number, value: Number(value), format, ...TOP };
const power = (value?: string | null) => number(value, "+0.00;-0.00;0.00");
const date = (value?: string) =>
  value ? { type: Date, value: new Date(value), format: "dd mmm yyyy", ...TOP } : null;

function prism(eye?: EyeReading) {
  if (!eye) return null;
  const parts = [
    eye.prismH && `${eye.prismH} ${eye.baseH}`,
    eye.prismV && `${eye.prismV} ${eye.baseV}`,
  ];
  return text(parts.filter(Boolean).join(", "));
}

const EYE_COLUMNS = ["SPH", "CYL", "AXIS", "ADD", "PD", "VA", "Prism and base"];
const EYE_WIDTHS = [8, 8, 7, 8, 7, 9, 18];
const eyeCells = (eye?: EyeReading) => [
  power(eye?.sph),
  power(eye?.cyl),
  number(eye?.axis, "0"),
  power(eye?.add),
  number(eye?.pd, "0.0"),
  text(eye?.va),
  prism(eye),
];

/** Every record as an Excel file, one row per eye test. Like the lookup, it is open to anyone who can reach the app. */
export async function GET() {
  await connection();

  try {
    const customers = await loadCustomers();
    // One sheet, so nobody has to notice a second tab to find the prescriptions.
    const file = await writeExcelFile(
      [
        header([
          "Name",
          "Phone",
          "Email",
          "Exam date",
          ...EYE_COLUMNS.map((name) => `Right ${name}`),
          ...EYE_COLUMNS.map((name) => `Left ${name}`),
          "PD total",
          "Vertex distance",
          "Notes",
        ]),
        ...customers.flatMap((customer) => {
          const details = [text(customer.fullName), text(customer.phone), text(customer.email)];
          if (customer.prescriptions.length === 0) return [details];
          return customer.prescriptions.map((test) => [
            ...details,
            date(test.examDate),
            ...eyeCells(test.OD),
            ...eyeCells(test.OS),
            number(test.pdTotal, "0.0"),
            number(test.vertexDistance, "0.0"),
            text(test.notes, true),
          ]);
        }),
      ],
      {
        sheet: "Records",
        orientation: "landscape",
        stickyRowsCount: 1,
        stickyColumnsCount: 1,
        columns: [28, 18, 28, 14, ...EYE_WIDTHS, ...EYE_WIDTHS, 9, 10, 50].map((width) => ({
          width,
        })),
      },
    ).toBuffer();

    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    return new Response(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="optovision-records-${today}.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("Exporting records failed:", describeDbError(error));
    return new Response("Couldn't create the file. Try again.", { status: 503 });
  }
}
