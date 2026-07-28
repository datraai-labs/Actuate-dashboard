import { BarChart3, CircleSlash2 } from "lucide-react";

export default function UsagePage() {
  return (
    <div className="page-shell space-y-8">
      <header className="border-b border-stone-300 pb-7">
        <p className="page-kicker">Developer platform</p>
        <h1 className="page-title">Usage</h1>
        <p className="mt-4 max-w-xl text-sm leading-6 text-stone-600">
          Processing and API consumption belong here once workers emit metering events.
        </p>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <Unavailable icon={BarChart3} title="Processing units" detail="Worker runtime metering is not connected." />
        <Unavailable icon={CircleSlash2} title="API requests" detail="The API does not persist request counters yet." />
      </div>
    </div>
  );
}

function Unavailable({ icon: Icon, title, detail }: { icon: typeof BarChart3; title: string; detail: string }) {
  return (
    <div className="card min-h-48 p-5">
      <Icon size={17} strokeWidth={1.2} className="text-stone-500" />
      <p className="mt-9 text-sm font-medium text-stone-900">{title}</p>
      <p className="mt-2 text-xs leading-5 text-stone-600">{detail}</p>
      <p className="technical-label mt-5">Not reported by backend</p>
    </div>
  );
}
