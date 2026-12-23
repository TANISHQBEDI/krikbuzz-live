import { cn } from '@/lib/utils';
import type { ConnectionStatus } from '@/lib/use-match-feed';

const copy: Record<ConnectionStatus, { label: string; dot: string }> = {
  live: { label: 'Live', dot: 'bg-[#4ade80] motion-safe:animate-pulse' },
  connecting: { label: 'Connecting…', dot: 'bg-board-muted' },
  reconnecting: { label: 'Reconnecting…', dot: 'bg-six' },
  offline: { label: 'Offline', dot: 'bg-[#f87171]' },
};

/** Connection state on the scoreboard. role=status so a screen reader hears "Reconnecting…" when the socket drops. */
export function ConnectionPill({ status }: { status: ConnectionStatus }) {
  const { label, dot } = copy[status];
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-xs font-medium text-board-text"
    >
      <span aria-hidden className={cn('size-2 rounded-full', dot)} />
      {label}
    </span>
  );
}
