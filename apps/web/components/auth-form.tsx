'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/** Only same-site paths: `?next=//evil.example` must not turn the login page into an open redirect. */
function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/match/demo';
}

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const { login, signup } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isSignup = mode === 'signup';

  async function onSubmit(form: FormData) {
    setBusy(true);
    setError(null);
    const email = String(form.get('email') ?? '');
    const password = String(form.get('password') ?? '');
    try {
      if (isSignup) await signup(email, password, String(form.get('name') ?? ''));
      else await login(email, password);
      router.replace(next);
    } catch (e) {
      setError(message(e, isSignup));
      setBusy(false);
    }
  }

  return (
    <form action={onSubmit} className="space-y-4" noValidate={false}>
      {isSignup && (
        <div className="space-y-1.5">
          <Label htmlFor="name">Name other fans see</Label>
          <Input
            id="name"
            name="name"
            required
            maxLength={40}
            autoComplete="nickname"
            className="h-11 text-base"
          />
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="h-11 text-base"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          required
          minLength={isSignup ? 8 : 1}
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          aria-describedby={isSignup ? 'password-hint' : undefined}
          className="h-11 text-base"
        />
        {isSignup && (
          <p id="password-hint" className="text-xs text-muted-foreground">
            At least 8 characters.
          </p>
        )}
      </div>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={busy}>
        {busy ? (isSignup ? 'Creating account…' : 'Logging in…') : isSignup ? 'Create account' : 'Log in'}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        {isSignup ? 'Already have an account? ' : 'New here? '}
        <Link
          href={`/${isSignup ? 'login' : 'signup'}?next=${encodeURIComponent(next)}`}
          className="font-medium text-outfield underline underline-offset-4"
        >
          {isSignup ? 'Log in' : 'Create an account'}
        </Link>
      </p>
    </form>
  );
}

function message(e: unknown, isSignup: boolean): string {
  if (!(e instanceof ApiError)) return 'Something went wrong. Try again.';
  if (e.status === 401) return 'That email and password don’t match. Check them and try again.';
  if (e.status === 409) return 'An account with this email already exists. Log in instead.';
  if (e.status === 400) return isSignup ? `Check the form: ${e.message}` : 'Enter your email and password.';
  return e.message;
}
