"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  PlayCircle,
  LayoutGrid,
  Settings,
  Key,
  Users,
  Database,
  Activity,
} from "lucide-react";

const navItems = [
  { href: "/sessions", label: "Sessions", icon: PlayCircle },
  { href: "/datasets", label: "Datasets", icon: Database },
];

const settingsItems = [
  { href: "/settings/workspaces", label: "Workspaces", icon: LayoutGrid },
  { href: "/settings/api-keys", label: "API Keys", icon: Key },
  { href: "/settings/members", label: "Members", icon: Users },
];

export function Sidebar() {
  const pathname = usePathname();

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(href + "/");

  return (
    <aside
      className="w-56 flex-shrink-0 flex flex-col border-r"
      style={{
        background: "var(--color-surface-bg)",
        borderColor: "var(--color-surface-border)",
      }}
    >
      {/* Logo */}
      <div
        className="flex items-center gap-2.5 px-6 py-6 border-b"
        style={{ borderColor: "var(--color-surface-border)" }}
      >
        <div className="w-7 h-7 flex items-center justify-center overflow-hidden rounded-full border" style={{ borderColor: "rgba(0,0,0,0.06)" }}>
          <img
            src="/logo.jpeg"
            className="w-full h-full object-cover select-none"
            style={{ filter: "invert(1)" }}
            alt="Datraai logo"
          />
        </div>
        <span className="font-medium text-xs tracking-[0.1em] uppercase text-gray-900">
          Actuate
        </span>
        <span
          className="ml-auto text-[9px] font-mono px-1 py-0.5 border"
          style={{
            borderColor: "rgba(0, 0, 0, 0.08)",
            background: "transparent",
            color: "#666666",
          }}
        >
          v0.1
        </span>
      </div>

      {/* Main Nav */}
      <nav className="flex-1 px-0 py-6 space-y-1">
        <p
          className="text-[10px] font-medium uppercase tracking-[0.12em] px-6 mb-3 text-gray-400"
        >
          Pipeline
        </p>
        <div className="space-y-0.5">
          {navItems.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-2.5 px-6 py-2.5 text-xs font-medium transition-all ${
                isActive(href)
                  ? "text-black font-semibold"
                  : "text-gray-600 hover:text-black hover:bg-black/[0.02]"
              }`}
              style={
                isActive(href)
                  ? {
                      borderLeft: "2px solid var(--color-brand-500)",
                      paddingLeft: "22px",
                      background: "transparent",
                    }
                  : {
                      borderLeft: "2px solid transparent",
                      paddingLeft: "22px",
                    }
              }
            >
              <Icon size={14} strokeWidth={isActive(href) ? 2 : 1.5} />
              <span className="tracking-[0.03em]">{label}</span>
            </Link>
          ))}
        </div>

        <div className="pt-6">
          <p
            className="text-[10px] font-medium uppercase tracking-[0.12em] px-6 mb-3 text-gray-400"
          >
            Settings
          </p>
          <div className="space-y-0.5">
            {settingsItems.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2.5 px-6 py-2.5 text-xs font-medium transition-all ${
                  isActive(href)
                    ? "text-black font-semibold"
                    : "text-gray-600 hover:text-black hover:bg-black/[0.02]"
                }`}
                style={
                  isActive(href)
                    ? {
                        borderLeft: "2px solid var(--color-brand-500)",
                        paddingLeft: "22px",
                        background: "transparent",
                      }
                    : {
                        borderLeft: "2px solid transparent",
                        paddingLeft: "22px",
                      }
                }
              >
                <Icon size={14} strokeWidth={isActive(href) ? 2 : 1.5} />
                <span className="tracking-[0.03em]">{label}</span>
              </Link>
            ))}
          </div>
        </div>
      </nav>

      {/* Footer */}
      <div
        className="px-6 py-5 border-t"
        style={{ borderColor: "var(--color-surface-border)" }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-6 h-6 flex items-center justify-center text-[10px] font-medium border"
            style={{
              borderColor: "rgba(0, 0, 0, 0.12)",
              color: "black",
              borderRadius: "2px",
            }}
          >
            D
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-gray-800 truncate">
              Default Workspace
            </p>
            <p className="text-[9px] font-mono tracking-[0.05em] text-gray-500">
              FREE TIER
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
