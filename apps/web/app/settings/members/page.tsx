import { Users } from "lucide-react";

export default function MembersPage() {
  return (
    <div className="p-8 max-w-3xl mx-auto space-y-8">
      <div className="flex items-end justify-between border-b pb-6" style={{ borderColor: "var(--color-surface-border)" }}>
        <div className="flex items-center gap-3">
          <Users size={18} className="text-gray-900" />
          <h1 className="text-3xl font-medium tracking-[0.05em] text-gray-900 uppercase">Members</h1>
        </div>
      </div>
      <div className="card px-6 py-6 space-y-3">
        <h2 className="text-xs font-mono uppercase tracking-[0.05em] text-gray-900">Invite-based Membership</h2>
        <p className="text-xs leading-relaxed text-gray-500 font-mono">
          Member invites and role management (owner / admin / member) will be available
          in an upcoming release. Current access is controlled via API keys.
        </p>
      </div>
    </div>
  );
}
