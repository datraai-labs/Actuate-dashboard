import { LayoutGrid } from "lucide-react";

export default function WorkspacesPage() {
  return (
    <div className="p-8 max-w-3xl mx-auto space-y-8">
      <div className="flex items-end justify-between border-b pb-6" style={{ borderColor: "var(--color-surface-border)" }}>
        <div className="flex items-center gap-3">
          <LayoutGrid size={18} className="text-gray-900" />
          <h1 className="text-3xl font-medium tracking-[0.05em] text-gray-900 uppercase">Workspaces</h1>
        </div>
      </div>
      <div className="card px-6 py-6 space-y-3">
        <h2 className="text-xs font-mono uppercase tracking-[0.05em] text-gray-900">Default Workspace</h2>
        <p className="text-xs leading-relaxed text-gray-500 font-mono">
          Workspace management (rename, member invites, plan) will be available in the next release.
          Currently, one workspace is provisioned per deployment.
        </p>
      </div>
    </div>
  );
}
