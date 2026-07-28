import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/layout/Sidebar";

export const metadata: Metadata = {
  title: {
    default: "Actuate Control Plane",
    template: "%s · Actuate",
  },
  description:
    "Operate multimodal robotics datasets from source through certification and export.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="flex h-screen overflow-hidden">
        <Sidebar />
        <main className="app-main flex-1 overflow-y-auto">{children}</main>
      </body>
    </html>
  );
}
