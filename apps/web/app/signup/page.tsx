import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthForm } from '@/components/auth-form';

export const metadata: Metadata = { title: 'Create account' };

export default function Page() {
  return (
    <main id="main" className="mx-auto w-full max-w-sm flex-1 px-4 py-10">
      <h1 className="font-board text-3xl font-bold">Create your account</h1>
      <p className="mb-6 mt-1 text-muted-foreground">
        Predict each over, climb the leaderboard and chat with other fans.
      </p>
      <Suspense>
        <AuthForm mode="signup" />
      </Suspense>
    </main>
  );
}
