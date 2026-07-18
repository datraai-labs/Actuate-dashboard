import { Database } from "lucide-react";

export default function DatasetsPage() {
  return (
    <div className="p-8 max-w-4xl mx-auto space-y-8">
      <div className="flex items-end justify-between border-b pb-6" style={{ borderColor: "var(--color-surface-border)" }}>
        <div className="flex items-center gap-3">
          <Database size={18} className="text-gray-900" />
          <h1 className="text-3xl font-medium tracking-[0.05em] text-gray-900 uppercase">Datasets</h1>
          <span
            className="text-[9px] font-mono border px-1.5 py-0.5"
            style={{ borderColor: "rgba(0, 0, 0, 0.08)", color: "#666666", borderRadius: "2px" }}
          >
            COMING SOON
          </span>
        </div>
      </div>
      <div
        className="card px-8 py-20 text-center"
      >
        <Database size={32} className="mx-auto mb-4 text-gray-700" />
        <h2 className="text-sm font-mono uppercase tracking-[0.05em] text-gray-900 mb-2">Dataset Catalog</h2>
        <p className="text-xs max-w-md mx-auto leading-relaxed text-gray-500 font-mono">
          The dataset catalog and marketplace surface has been explicitly deferred per product decision.
          Completed sessions and their episodes will appear here as a browseable, filterable catalog.
        </p>
      </div>
    </div>
  );
}
