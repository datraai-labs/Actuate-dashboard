import Link from "next/link";
import { ArrowUpRight, KeyRound, Users, Workflow } from "lucide-react";

const links = [
  { href: "/settings/workspaces", label: "Workspace", detail: "Inspect workspace identity and configuration.", icon: Workflow },
  { href: "/api-keys", label: "API keys", detail: "Create and revoke workspace-scoped developer keys.", icon: KeyRound },
  { href: "/settings/members", label: "Members", detail: "Review the current workspace membership surface.", icon: Users },
];

export default function SettingsPage() {
  return (
    <div className="page-shell space-y-8">
      <header className="border-b border-stone-300 pb-7">
        <p className="page-kicker">Account / environment</p>
        <h1 className="page-title">Settings</h1>
        <p className="mt-4 max-w-xl text-sm leading-6 text-stone-600">
          Actuate Core is connected through the crash-isolated local worker. Customer SSO
          remains intentionally unclaimed; API-key authentication is the active adapter.
        </p>
      </header>
      <div className="grid border-l border-t border-stone-300 md:grid-cols-3">
        {links.map(({ href, label, detail, icon: Icon }) => (
          <Link key={href} href={href} className="group min-h-52 border-b border-r border-stone-300 bg-[#fafaf7]/70 p-5 hover:bg-white">
            <div className="flex items-center justify-between">
              <Icon size={17} strokeWidth={1.25} className="text-stone-500" />
              <ArrowUpRight size={14} className="text-stone-400 group-hover:text-brand-700" />
            </div>
            <h2 className="mt-12 text-base font-medium">{label}</h2>
            <p className="mt-2 text-xs leading-5 text-stone-600">{detail}</p>
          </Link>
        ))}
      </div>
      <div className="border border-stone-300 bg-[#e5ebea] p-4 font-mono text-[10px] leading-5 text-stone-600">
        ENVIRONMENT · LOCAL &nbsp; / &nbsp; AUTH · EXPLICIT API KEY &nbsp; / &nbsp;
        PROCESSOR · ACTUATE CORE CONNECTED
      </div>
    </div>
  );
}
