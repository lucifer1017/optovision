import type { Eye, EyeReading } from "@/lib/prescription";

export const EYE_NAME: Record<Eye, string> = { OD: "Right eye", OS: "Left eye" };

const signed = (value: string) => (Number(value) > 0 ? `+${value}` : value);

/** One eye's prescription, written the way an optometrist would. */
export function EyeReadingView({ eye, reading }: { eye: Eye; reading?: EyeReading | null }) {
  const details = reading && [
    reading.add && `ADD ${signed(reading.add)}`,
    reading.pd && `PD ${reading.pd} mm`,
    reading.va && `VA ${reading.va}`,
    reading.prismH && `Prism ${reading.prismH} base ${reading.baseH}`,
    reading.prismV && `Prism ${reading.prismV} base ${reading.baseV}`,
  ];

  return (
    <section>
      <h3>
        {EYE_NAME[eye]} <span className="text-muted">{eye}</span>
      </h3>
      {reading ? (
        <>
          <p className="mt-2 font-mono text-2xl tabular-nums sm:text-3xl">
            {signed(reading.sph)}
            {reading.cyl && ` / ${signed(reading.cyl)}`}
            {reading.axis !== null && ` × ${reading.axis}`}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-6 font-mono text-sm text-muted">
            {details?.filter(Boolean).map((text) => <span key={text}>{text}</span>)}
          </p>
        </>
      ) : (
        <p className="mt-2 text-xl text-muted">Not recorded</p>
      )}
    </section>
  );
}
