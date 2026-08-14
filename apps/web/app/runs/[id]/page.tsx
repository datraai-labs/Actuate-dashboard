import Link from "next/link";
import SessionDetailPage from "@/app/sessions/[id]/page";

export default async function RunDetailPage({
  params,
}: PageProps<"/runs/[id]">) {
  const { id } = await params;

  if (id === "jarvis-l4-demo") {
    return (
      <main className="mx-auto w-full max-w-4xl px-6 py-16 lg:px-10">
        <section className="card p-8 lg:p-12">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-brand-700">
            Research demo unavailable
          </p>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-stone-950">
            Inspection media is not included in this build.
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-7 text-stone-600">
            The previous capture-derived preview was removed because its consent and
            redistribution terms were not documented. Process a consented source to inspect
            real run artifacts, quality evidence, and exports here.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/runs/new" className="btn btn-primary">
              Start a consented run
            </Link>
            <Link href="/runs" className="btn btn-secondary">
              View processing runs
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return <SessionDetailPage />;
}
