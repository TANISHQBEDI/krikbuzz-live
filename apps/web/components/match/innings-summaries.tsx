import type { InningsSummaryMessage } from '@krikbuzz/shared';

/** G2: the AI summary with three highlights, posted when an innings ends. */
export function InningsSummaries({ summaries }: { summaries: InningsSummaryMessage[] }) {
  if (summaries.length === 0) return null;
  return (
    <div className="space-y-3">
      {[...summaries].reverse().map((s) => (
        <section
          key={s.innings}
          aria-labelledby={`summary-${s.innings}`}
          className="rounded-lg border-l-4 border-six bg-card p-4 ring-1 ring-border"
        >
          <h3 id={`summary-${s.innings}`} className="font-board text-lg font-semibold">
            {s.innings === 1 ? 'First' : 'Second'} innings summary
          </h3>
          <p className="mt-1 leading-relaxed">{s.summary}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[0.95rem]">
            {s.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
