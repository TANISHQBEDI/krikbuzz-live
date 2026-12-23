'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Minimal typing for the Web Speech API (not in lib.dom for every browser). */
interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const noop = () => () => {};

/**
 * Bonus: voice "Ask the match". The browser turns speech into text (Chrome, Edge, Safari); the text goes through the
 * same Ask endpoint as typing, so the same grounding rules apply. Hidden where the browser can't do it.
 */
export function useSpeechInput(onText: (text: string) => void) {
  const supported = useSyncExternalStore(
    noop,
    () => !!ctor(),
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const handler = useRef(onText);
  useEffect(() => {
    handler.current = onText;
  });

  const start = useCallback(() => {
    const C = ctor();
    if (!C) return;
    setError(null);
    const r = new C();
    r.lang = 'en-IN';
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (ev) => {
      const text = ev.results[0]?.[0]?.transcript?.trim();
      if (text) handler.current(text);
    };
    r.onerror = (ev) => {
      setError(
        ev.error === 'not-allowed'
          ? 'Microphone access is blocked. Allow it in the browser, or type your question.'
          : ev.error === 'no-speech'
            ? 'Didn’t catch that. Tap the mic and try again.'
            : 'Voice input stopped. Type your question instead.',
      );
    };
    r.onend = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
  }, []);

  const stop = useCallback(() => rec.current?.stop(), []);
  useEffect(() => () => rec.current?.stop(), []);

  return { supported, listening, error, start, stop };
}
