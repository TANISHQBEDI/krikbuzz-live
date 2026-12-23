'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';

/** Shown in place of a form that needs an account (predictions, chat). */
export function LoginPrompt({ action }: { action: string }) {
  const next = encodeURIComponent(usePathname() ?? '/');
  return (
    <div className="rounded-lg border border-dashed p-5 text-center">
      <p className="text-muted-foreground">Log in to {action}.</p>
      <div className="mt-3 flex justify-center gap-2">
        <Button asChild size="lg">
          <Link href={`/login?next=${next}`}>Log in</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href={`/signup?next=${next}`}>Create an account</Link>
        </Button>
      </div>
    </div>
  );
}
