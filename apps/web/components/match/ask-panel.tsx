'use client';

import type { AskResponse } from '@krikbuzz/shared';
import { MicIcon, SquareIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useSpeechInput } from '@/lib/use-speech-input';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'What is the required run rate?',
  'Who is the best bowler?',
  'Who is batting?',
];

interface Turn {
  id: number;
  question: string;
  answer?: AskResponse;
  error?: string;
}

/**
 * M6(b) "Ask the match". Answers come from the stored match data: common questions are answered by code, others are
 * phrased by the AI and checked against the data. The label under each answer says which, and as of which ball.
 * Bonus: ask by voice where the browser supports speech recognition.
 */
export function AskPanel({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const nextId = useRef(1);
  const input = useRef<HTMLInputElement>(null);
  const speech = useSpeechInput((heard) => {
    setQuestion(heard);
    void ask(heard);
  });

  useEffect(() => {
    if (speech.error) input.current?.focus();
  }, [speech.error]);

  async function ask(raw: string) {
    const q = raw.trim();
    if (!q || busy) return;
    const id = nextId.current++;
    setTurns((t) => [{ id, question: q }, ...t].slice(0, 20));
    setQuestion('');
    setBusy(true);
    try {
      const answer = await api.ask(matchId, q);
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, answer } : x)));
    } catch (e) {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, error: askError(e) } : x)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
        className="space-y-2"
      >
        <Label htmlFor="ask-input" className="font-board text-xl font-semibold">
          Ask about this match
        </Label>
        <p id="ask-hint" className="text-sm text-muted-foreground">
          Answers come only from this match’s data. If the data can’t answer, it says so instead of guessing.
        </p>
        <div className="flex gap-2">
          <Input
            ref={input}
            id="ask-input"
            value={question}
            maxLength={300}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Who is the top scorer?"
            autoComplete="off"
            className="h-11 text-base"
            aria-describedby="ask-hint"
          />
          {speech.supported && (
            <Button
              type="button"
              size="icon-lg"
              variant={speech.listening ? 'destructive' : 'outline'}
              className="size-11"
              onClick={speech.listening ? speech.stop : speech.start}
              aria-label={speech.listening ? 'Stop listening' : 'Ask by voice'}
              aria-pressed={speech.listening}
            >
              {speech.listening ? <SquareIcon /> : <MicIcon />}
            </Button>
          )}
          <Button type="submit" size="lg" className="h-11 px-5" disabled={!question.trim() || busy}>
            Ask
          </Button>
        </div>
        {speech.listening && (
          <p role="status" className="text-sm text-outfield">
            Listening… ask your question.
          </p>
        )}
        {speech.error && (
          <p role="alert" className="text-sm text-destructive">
            {speech.error}
          </p>
        )}
      </form>

      <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
        {SUGGESTIONS.map((s) => (
          <Button
            key={s}
            variant="secondary"
            size="sm"
            className="h-9 rounded-full px-3"
            onClick={() => void ask(s)}
            disabled={busy}
          >
            {s}
          </Button>
        ))}
      </div>

      <ol aria-live="polite" aria-label="Answers" className="space-y-3">
        {turns.map((t) => (
          <li key={t.id} className="rounded-lg bg-card p-3 ring-1 ring-border">
            <p className="font-medium">{t.question}</p>
            {t.answer ? (
              <>
                <p className={cn('mt-1.5 leading-relaxed', t.answer.refused && 'text-muted-foreground')}>
                  {t.answer.answer}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t.answer.source === 'data'
                    ? 'Read from the match data'
                    : 'Written by AI, checked against the match data'}
                  {t.answer.asOf &&
                    `, as of ${t.answer.asOf.overs} overs in innings ${t.answer.asOf.innings}`}
                </p>
              </>
            ) : t.error ? (
              <p className="mt-1.5 text-destructive">{t.error}</p>
            ) : (
              <p className="mt-1.5 animate-pulse text-muted-foreground">Checking the match data…</p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function askError(e: unknown): string {
  if (!(e instanceof ApiError)) return 'Couldn’t get an answer. Try again.';
  if (e.status === 429) return `You’ve asked a lot just now. Try again in ${e.retryAfterSec ?? 30}s.`;
  if (e.status === 503)
    return 'The AI is unavailable right now. Common questions (score, top scorer, best bowler, run rate) still work.';
  return e.message;
}
