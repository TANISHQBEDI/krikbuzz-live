import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthForm } from '@/components/auth-form';

export const metadata: Metadata = { title: 'Log in' };

export default function Page() {
  return (
    <main id="main" className="mx-auto w-full max-w-sm flex-1 px-4 py-10">
      <h1 className="font-board text-3xl font-bold">Log in</h1>
      <p className="mb-6 mt-1 text-muted-foreground">
        Log in to predict overs and chat. You can follow the score without an account.
      </p>
      <Suspense>
        <AuthForm mode="login" />
      </Suspense>
    </main>
  );
}
