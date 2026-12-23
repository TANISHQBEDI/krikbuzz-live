'use client';

import type { ChatMessageEvent } from '@krikbuzz/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, ApiError } from '@/lib/api';
import { clearSession, useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { LoginPrompt } from './login-prompt';

const MAX_LEN = 280;

/**
 * M5 fan chat. Messages arrive over the socket (the POST's own message arrives there too; the reducer dedupes by
 * id). The server enforces 5 messages per 10 s (429 + Retry-After) and AI moderation (422): this panel explains both.
 */
export function ChatPanel({ matchId, messages }: { matchId: string; messages: ChatMessageEvent[] }) {
  const { user, ready } = useAuth();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const list = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // Follow new messages only while the fan is at the bottom: don't yank them away from what they're reading.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const waiting = waitUntil > now;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [waiting]);

  async function send() {
    const body = text.trim();
    if (!body || busy || waiting) return;
    setBusy(true);
    setError(null);
    try {
      await api.chat(matchId, body);
      setText('');
      pinned.current = true;
    } catch (e) {
      if (!(e instanceof ApiError)) setError('Couldn’t send. Try again.');
      else if (e.status === 401) clearSession();
      else if (e.status === 422) setError('Message blocked: it looks abusive. Keep it about the cricket.');
      else if (e.status === 429) {
        const sec = e.retryAfterSec ?? 10;
        setWaitUntil(Date.now() + sec * 1000);
        setNow(Date.now());
        setError('You’re sending fast: up to 5 messages every 10 seconds.');
      } else setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const secondsLeft = Math.ceil((waitUntil - now) / 1000);

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={list}
        role="log"
        aria-label="Fan chat"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="h-[min(45vh,28rem)] overflow-y-auto rounded-lg bg-card p-3 ring-1 ring-border focus-visible:ring-2 focus-visible:ring-ring"
      >
        {messages.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground">
            No messages yet. Say something about the match.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {messages.map((m) => (
              <li key={m.id} className="text-[0.95rem] leading-snug">
                <span className={cn('font-semibold', user?.name === m.user && 'text-outfield')}>
                  {m.user}
                </span>{' '}
                <time className="text-xs text-muted-foreground" dateTime={m.at}>
                  {new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </time>
                <p className="break-words">{m.text}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!ready ? null : !user ? (
        <LoginPrompt action="chat with other fans" />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="space-y-2"
        >
          <Label htmlFor="chat-input" className="sr-only">
            Message
          </Label>
          <div className="flex gap-2">
            <Input
              id="chat-input"
              value={text}
              maxLength={MAX_LEN}
              onChange={(e) => setText(e.target.value)}
              placeholder="Say something about the match"
              autoComplete="off"
              className="h-11 text-base"
              aria-describedby="chat-hint"
              aria-invalid={error ? true : undefined}
            />
            <Button type="submit" size="lg" className="h-11 px-5" disabled={!text.trim() || busy || waiting}>
              {waiting ? `${secondsLeft}s` : busy ? 'Sending…' : 'Send'}
            </Button>
          </div>
          <p id="chat-hint" className="text-xs text-muted-foreground tabular">
            {text.length}/{MAX_LEN}
          </p>
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>
                {error}
                {waiting && ` You can send again in ${secondsLeft}s.`}
              </AlertDescription>
            </Alert>
          )}
        </form>
      )}
    </div>
  );
}
