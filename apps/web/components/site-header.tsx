'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';

export function SiteHeader() {
  return (
    <header className="bg-outfield-deep text-board-text">
      <div className="mx-auto flex h-12 w-full max-w-6xl items-center justify-between gap-3 px-4">
        <Link
          href="/"
          className="font-board text-xl font-bold tracking-wide focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Krikbuzz Live
        </Link>
        {/* The account links read the URL (to come back here after logging in), so they render after the shell. */}
        <Suspense fallback={<span className="min-h-8" />}>
          <AccountNav />
        </Suspense>
      </div>
    </header>
  );
}

function AccountNav() {
  const { user, ready, logout } = useAuth();
  const pathname = usePathname();
  const next = pathname && !pathname.startsWith('/login') && !pathname.startsWith('/signup') ? pathname : '/';

  return (
    <nav aria-label="Account" className="flex min-h-8 items-center gap-2 text-sm">
      {!ready ? null : user ? (
        <>
          <span className="max-w-[10rem] truncate text-board-muted" title={user.email}>
            {user.name}
            {user.role === 'admin' && <span className="ml-1 text-six">(admin)</span>}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="text-board-text hover:bg-white/10 hover:text-white"
            onClick={logout}
          >
            Log out
          </Button>
        </>
      ) : (
        <Button asChild size="sm" variant="secondary">
          <Link href={`/login?next=${encodeURIComponent(next)}`}>Log in</Link>
        </Button>
      )}
    </nav>
  );
}
