"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      className="cursor-pointer rounded-full bg-neutral-900 px-6 py-2.5 font-medium text-white"
      onClick={() => window.print()}
    >
      Save as PDF
    </button>
  );
}
