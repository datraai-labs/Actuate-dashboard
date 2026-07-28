import Link from "next/link";

const stages = [
  "ingest", "perceive", "canonical", "label_actions", "retarget",
  "certify", "language", "package", "viz",
];

export default function DocumentationPage() {
  return (
    <div className="page-shell space-y-10">
      <header className="border-b border-stone-300 pb-7">
        <p className="page-kicker">Developer platform</p>
        <h1 className="page-title">Documentation</h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-stone-600">
          Local commands below reflect the callable Actuate Core package. Cloud API
          examples remain in the integration contract until the public v1 router exists.
        </p>
      </header>

      <section className="grid gap-8 xl:grid-cols-[220px_minmax(0,1fr)]">
        <div>
          <p className="technical-label">Local quickstart</p>
          <p className="mt-3 text-xs leading-5 text-stone-600">
            Uses project-scoped local auth and does not require AWS credentials.
          </p>
        </div>
        <CodeBlock code={`export ACTUATE_HOME="$PWD/out/local-auth"\nactuate login --local\nactuate process "hf://Elon7069/DatraAI" \\\n  --task "prepare and pour a hot beverage into cups" \\\n  --rig head_mounted \\\n  --embodiment franka_panda \\\n  --export lerobot_v3`} />
      </section>

      <section className="grid gap-8 border-t border-stone-300 pt-8 xl:grid-cols-[220px_minmax(0,1fr)]">
        <div>
          <p className="technical-label">Core stage contract</p>
          <p className="mt-3 text-xs leading-5 text-stone-600">
            The CLI and future worker call the same Python pipeline.
          </p>
        </div>
        <div className="grid grid-cols-2 border-l border-t border-stone-300 sm:grid-cols-3">
          {stages.map((stage, index) => (
            <div key={stage} className="border-b border-r border-stone-300 bg-[#fafaf7]/70 p-4">
              <span className="font-mono text-[9px] text-stone-400">{String(index + 1).padStart(2, "0")}</span>
              <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.08em] text-stone-800">{stage.replaceAll("_", " ")}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-8 border-t border-stone-300 pt-8 xl:grid-cols-[220px_minmax(0,1fr)]">
        <div>
          <p className="technical-label">Cloud API status</p>
        </div>
        <div className="border border-amber-900/20 bg-amber-50/30 p-4 text-xs leading-5 text-amber-900">
          The customer-facing <code className="font-mono">/v1/datasets</code>, <code className="font-mono">/v1/runs</code>,
          artifact, export, and usage endpoints are specified but not implemented. See the{" "}
          <Link href="/settings" className="underline underline-offset-2">integration status</Link>.
        </div>
      </section>
    </div>
  );
}

function CodeBlock({ code }: { code: string }) {
  return (
    <pre className="overflow-x-auto border border-stone-700 bg-[#20211f] p-5 font-mono text-[11px] leading-6 text-stone-200">
      <code>{code}</code>
    </pre>
  );
}
