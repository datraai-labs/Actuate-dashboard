"use client";

import { useEffect, useState } from "react";
import { LayoutGrid, Loader2 } from "lucide-react";
import { listWorkspaces, updateWorkspaceMode, Workspace } from "@/lib/api";

const modes = [
  { id: "lab", label: "Frontier lab / research org", detail: "Bulk sources, API access, provenance, and advanced controls are foregrounded." },
  { id: "company", label: "Robotics company", detail: "Consent, redaction, and per-episode deliverability remain front and center." },
  { id: "individual", label: "Researcher / student", detail: "The guided upload path stays compact; advanced controls remain collapsed." },
] as const;

export default function WorkspacesPage() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listWorkspaces().then(([value]) => setWorkspace(value ?? null)).catch((caught) => setError((caught as Error).message));
  }, []);

  async function change(mode: Workspace["mode"]) {
    if (!workspace) return;
    setSaving(true);
    try {
      setWorkspace(await updateWorkspaceMode(workspace.id, mode));
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-shell max-w-4xl space-y-8">
      <header className="flex items-end justify-between border-b border-stone-300 pb-6">
        <div className="flex items-center gap-3"><LayoutGrid size={18} /><div><p className="page-kicker">Workspace defaults</p><h1 className="page-title">Persona-aware surface</h1></div></div>
        {saving && <Loader2 size={15} className="animate-spin" />}
      </header>
      <p className="max-w-2xl text-sm leading-6 text-stone-600">This changes which controls open first and how much guidance is visible. It never forks the pipeline, certificate, or API contract.</p>
      {error && <div className="border border-red-300 p-3 text-xs text-red-800">{error}</div>}
      <div className="grid border-l border-t border-stone-300 md:grid-cols-3">
        {modes.map((mode) => <button key={mode.id} type="button" disabled={!workspace || saving} onClick={() => change(mode.id)} className={`min-h-52 border-b border-r border-stone-300 p-5 text-left ${workspace?.mode === mode.id ? "bg-stone-900 text-white" : "bg-[#fafaf7]"}`}><p className="font-mono text-[9px] uppercase tracking-[0.1em]">{workspace?.mode === mode.id ? "Active" : "Mode"}</p><h2 className="mt-10 text-sm font-medium">{mode.label}</h2><p className={`mt-3 text-xs leading-5 ${workspace?.mode === mode.id ? "text-stone-300" : "text-stone-600"}`}>{mode.detail}</p></button>)}
      </div>
      {workspace && <div className="border border-stone-300 bg-[#efeee9] p-4 font-mono text-[10px] text-stone-600">{workspace.name} / {workspace.slug} / mode: {workspace.mode}</div>}
    </div>
  );
}
