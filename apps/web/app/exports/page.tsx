import { FileOutput } from "lucide-react";

export default function ExportsPage() {
  return (
    <div className="page-shell space-y-8">
      <header className="border-b border-stone-300 pb-7">
        <p className="page-kicker">Delivery registry</p>
        <h1 className="page-title">Exports</h1>
        <p className="mt-4 max-w-xl text-sm leading-6 text-stone-600">
          Generated LeRobot v3, RLDS, and canonical artifacts will appear here
          after the artifact API and signed delivery path are connected.
        </p>
      </header>
      <div className="card flex min-h-72 items-center justify-center p-8 text-center">
        <div>
          <FileOutput size={28} strokeWidth={1.1} className="mx-auto text-stone-400" />
          <p className="mt-5 font-mono text-xs uppercase tracking-[0.1em] text-stone-700">No export records available</p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-stone-500">
            The current API exposes episode results but has no persisted Export entity.
            The UI will not synthesize download links.
          </p>
        </div>
      </div>
    </div>
  );
}
