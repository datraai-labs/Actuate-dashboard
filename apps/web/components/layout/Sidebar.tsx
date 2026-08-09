"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Database,
  Activity,
  BarChart3,
  BookOpen,
  Boxes,
  Crosshair,
  FileOutput,
  Gauge,
  KeyRound,
  Play,
  Settings2,
} from "lucide-react";

const workspaceItems = [
  { href: "/overview", label: "Overview", icon: Gauge },
  { href: "/datasets", label: "Datasets", icon: Database },
  { href: "/runs", label: "Processing Runs", icon: Activity },
  { href: "/runs/jarvis-l4-demo", label: "Frame Inspector", icon: Crosshair },
  { href: "/runs/new", label: "New Run", icon: Play },
];

const developerItems = [
  { href: "/api-keys", label: "API Keys", icon: KeyRound },
  { href: "/usage", label: "Usage", icon: BarChart3 },
  { href: "/exports", label: "Exports", icon: FileOutput },
  { href: "/docs", label: "Documentation", icon: BookOpen },
];

export function Sidebar() {
  const pathname = usePathname();

  const isActive = (href: string) =>
    pathname === href ||
    (href !== "/runs" && pathname.startsWith(href + "/")) ||
    (href === "/runs" && pathname.startsWith("/runs/") && pathname !== "/runs/new");

  const renderItems = (items: typeof workspaceItems) =>
    items.map(({ href, label, icon: Icon }) => (
      <Link
        key={href}
        href={href}
        className={`group flex items-center gap-3 border-l-2 px-5 py-2.5 text-[11px] transition-colors ${
          isActive(href)
            ? "border-brand-500 bg-black/[0.035] text-black"
            : "border-transparent text-stone-600 hover:bg-black/[0.02] hover:text-black"
        }`}
      >
        <Icon size={14} strokeWidth={isActive(href) ? 2 : 1.4} />
        <span className="tracking-[0.025em]">{label}</span>
        {isActive(href) && (
          <span className="ml-auto font-mono text-[9px] text-brand-600">●</span>
        )}
      </Link>
    ));

  return (
    <>
      <header className="fixed inset-x-0 top-0 z-40 flex h-[57px] items-center justify-between border-b border-stone-300 bg-[#edf1f1]/95 px-4 lg:hidden">
        <Link href="/overview" className="flex items-baseline gap-2 text-black">
          <span className="text-lg font-semibold tracking-[-0.08em]">datra<span className="font-mono text-[0.78em] font-normal">AI</span></span>
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brand-600">Actuate</span>
        </Link>
        <nav className="flex items-center gap-1">
          <Link href="/runs" className="p-2 text-stone-600" aria-label="Processing runs"><Activity size={16} /></Link>
          <Link href="/runs/new" className="p-2 text-stone-900" aria-label="New run"><Play size={16} /></Link>
          <Link href="/settings" className="p-2 text-stone-600" aria-label="Settings"><Settings2 size={16} /></Link>
        </nav>
      </header>

      <aside className="hidden w-[252px] flex-shrink-0 flex-col border-r border-stone-300 bg-[#e5ebea] lg:flex">
        <div className="border-b border-stone-300 px-5 py-6">
          <Link href="/overview" className="flex items-baseline gap-2 text-black">
            <span className="text-[23px] font-semibold tracking-[-0.08em]">
              datra<span className="font-mono text-[0.72em] font-normal">AI</span>
            </span>
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brand-600">
              Actuate
            </span>
          </Link>
          <div className="mt-5 flex items-center gap-2 border-t border-stone-300 pt-4">
            <span className="h-1.5 w-1.5 bg-brand-500" />
            <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-stone-600">
              Local control plane
            </span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto py-6">
          <p className="mb-2 px-5 font-mono text-[9px] uppercase tracking-[0.16em] text-stone-500">
            Data operations
          </p>
          <div>{renderItems(workspaceItems)}</div>
          <p className="mb-2 mt-7 px-5 font-mono text-[9px] uppercase tracking-[0.16em] text-stone-500">
            Developer platform
          </p>
          <div>{renderItems(developerItems)}</div>
        </nav>

        <div className="border-t border-stone-300">
          <Link
            href="/settings"
            className={`flex items-center gap-3 border-l-2 px-5 py-3 text-[11px] ${
              isActive("/settings")
                ? "border-brand-500 text-black"
                : "border-transparent text-stone-600"
            }`}
          >
            <Settings2 size={14} strokeWidth={1.5} />
            Settings
          </Link>
          <div className="flex items-center gap-3 border-t border-stone-300 px-5 py-4">
            <div className="flex h-7 w-7 items-center justify-center border border-stone-400 bg-[#fafaf7] font-mono text-[10px]">
              D
            </div>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-stone-900">
                Default Workspace
              </p>
              <p className="font-mono text-[8px] uppercase tracking-[0.12em] text-stone-500">
                Development
              </p>
            </div>
            <Boxes size={13} className="ml-auto text-stone-400" />
          </div>
        </div>
      </aside>
    </>
  );
}
