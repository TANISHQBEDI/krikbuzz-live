import { MatchList } from '@/components/match-list';

export default function Home() {
  return (
    <main id="main" className="mx-auto w-full max-w-2xl flex-1 px-4 py-6">
      <h1 className="font-board text-4xl font-bold leading-tight">Every ball, as it’s bowled</h1>
      <p className="mt-2 max-w-prose text-muted-foreground">
        Follow the score live, call the runs in the next over, chat with other fans and ask the match anything
        its data can answer.
      </p>
      <h2 className="mb-3 mt-8 font-board text-xl font-semibold">Matches</h2>
      <MatchList />
    </main>
  );
}
