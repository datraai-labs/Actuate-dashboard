"use client";

import { useEffect, useState } from "react";
import { getWorkspaceSettings, createAPIKey, deleteAPIKey, listWorkspaces, WorkspaceSettings, APIKeyCreated } from "@/lib/api";
import { Key, Plus, Trash2, Copy, CheckCircle2, Loader2, Eye, EyeOff } from "lucide-react";

export default function APIKeysPage() {
  const [settings, setSettings] = useState<WorkspaceSettings | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [createdKey, setCreatedKey] = useState<APIKeyCreated | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const workspaces = await listWorkspaces();
      const workspace = workspaces[0];
      if (!workspace) throw new Error("No workspace is available.");
      setWorkspaceId(workspace.id);
      const data = await getWorkspaceSettings(workspace.id);
      setSettings(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void listWorkspaces()
      .then(async (workspaces) => {
        const workspace = workspaces[0];
        if (!workspace) throw new Error("No workspace is available.");
        const data = await getWorkspaceSettings(workspace.id);
        if (!active) return;
        setWorkspaceId(workspace.id);
        setSettings(data);
      })
      .catch((caught) => {
        if (active) setError((caught as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setCreating(true);
    try {
      if (!workspaceId) throw new Error("Workspace is still loading.");
      const key = await createAPIKey(workspaceId, newKeyName.trim());
      setCreatedKey(key);
      setNewKeyName("");
      await load();
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(keyId: string) {
    if (!confirm("Delete this API key? This action cannot be undone.")) return;
    if (!workspaceId) return;
    await deleteAPIKey(workspaceId, keyId);
    await load();
  }

  async function copyToClipboard(text: string, id: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="page-shell max-w-4xl space-y-8">
      <div className="flex items-end justify-between border-b pb-6" style={{ borderColor: "var(--color-surface-border)" }}>
        <div>
          <p className="page-kicker">Developer credentials</p>
          <div className="flex items-center gap-3">
            <Key size={18} className="text-gray-900" />
            <h1 className="page-title">API Keys</h1>
          </div>
          <p className="mt-4 max-w-xl text-sm leading-6 text-stone-600">
            Keys are workspace-scoped, shown once at creation, and stored as hashes by the API.
          </p>
        </div>
      </div>

      {error && (
        <div className="border border-red-900/20 bg-red-50/30 p-3 font-mono text-xs text-red-800">
          API unavailable — {error}
        </div>
      )}

      {/* New key created banner */}
      {createdKey && (
        <div
          className="card px-5 py-4 space-y-3"
          style={{ borderColor: "rgba(0,0,0,0.15)" }}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 size={13} className="text-gray-900" />
            <p className="text-xs font-mono uppercase tracking-[0.02em] text-gray-900 font-medium">
              API key created — copy it now, it won&apos;t be shown again
            </p>
          </div>
          <div className="flex items-center gap-2">
            <code
              className="flex-1 px-3 py-2 border text-xs font-mono text-gray-900"
              style={{ borderColor: "rgba(0,0,0,0.08)", background: "#ffffff" }}
            >
              {showKey ? createdKey.plaintext_key : "act_" + "•".repeat(32)}
            </code>
            <button className="btn btn-secondary text-xs py-2 px-3" onClick={() => setShowKey((v) => !v)}>
              {showKey ? <EyeOff size={11} /> : <Eye size={11} />}
            </button>
            <button
              className="btn btn-secondary text-xs py-2 px-3"
              onClick={() => copyToClipboard(createdKey.plaintext_key, "new")}
            >
              {copiedId === "new" ? <CheckCircle2 size={11} /> : <Copy size={11} />}
            </button>
          </div>
          <button
            className="text-[10px] uppercase tracking-[0.05em] text-gray-500 hover:text-black"
            onClick={() => setCreatedKey(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Create new key */}
      <div className="card px-5 py-5">
        <h2 className="text-xs uppercase tracking-[0.05em] text-gray-900 mb-4">Create New API Key</h2>
        <form onSubmit={handleCreate} className="flex gap-3">
          <input
            id="new-api-key-name"
            className="input flex-1 text-xs"
            placeholder="Key name (e.g. production-worker)"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={creating || !newKeyName.trim()}
            id="create-api-key-btn"
          >
            {creating ? <Loader2 size={11} className="animate-spin" /> : <Plus size={11} />}
            Create
          </button>
        </form>
      </div>

      {/* Keys list */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3.5 border-b" style={{ borderColor: "var(--color-surface-border)" }}>
          <h2 className="text-xs uppercase tracking-[0.05em] text-gray-900 font-medium">
            Existing Keys ({settings?.api_keys.length ?? 0})
          </h2>
        </div>
        {loading ? (
          <div className="px-5 py-6 space-y-3">
            <div className="skeleton h-3.5 w-1/3" />
            <div className="skeleton h-3.5 w-1/4" />
          </div>
        ) : settings?.api_keys.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs font-mono text-gray-500 uppercase tracking-[0.05em]">
            No API keys yet. Create one above.
          </div>
        ) : (
          (settings?.api_keys ?? []).map((key: import("@/lib/api").APIKey) => (
            <div
              key={key.id}
              className="flex items-center gap-4 px-5 py-4 border-b"
              style={{ borderColor: "var(--color-surface-border)" }}
            >
              <Key size={13} className="text-gray-900" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-mono text-gray-900 font-medium">{key.name}</p>
                <p className="text-[10px] font-mono mt-1 text-gray-500">
                  {key.key_prefix}••••••••
                </p>
              </div>
              <div className="text-[10px] font-mono text-right text-gray-500">
                <p>Created {new Date(key.created_at).toLocaleDateString()}</p>
                {key.last_used_at && (
                  <p>Last used {new Date(key.last_used_at).toLocaleDateString()}</p>
                )}
              </div>
              <button
                className="btn btn-danger text-xs py-1.5 px-2.5"
                onClick={() => handleDelete(key.id)}
                id={`delete-key-${key.id}`}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))
        )}
      </div>

      <div
        className="px-4 py-3 border text-xs font-mono"
        style={{ borderColor: "rgba(0,0,0,0.08)", color: "#666666" }}
      >
        <strong className="text-gray-900 uppercase tracking-[0.02em] font-semibold mr-1">Local development:</strong>
        the dashboard uses the configured development auth adapter. The fallback is
        disabled from production builds.
      </div>
    </div>
  );
}
