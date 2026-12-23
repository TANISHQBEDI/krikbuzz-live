'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useMatchFeed } from '@/lib/use-match-feed';
import { useMediaQuery } from '@/lib/use-media-query';
import { useScorecard } from '@/lib/use-scorecard';
import { AskPanel } from './ask-panel';
import { BallAnnouncer } from './ball-announcer';
import { BallFeed } from './ball-feed';
import { ChatPanel } from './chat-panel';
import { LeaderboardPanel } from './leaderboard-panel';
import { PredictPanel } from './predict-panel';
import { ScorecardView } from './scorecard-view';
import { Scoreboard } from './scoreboard';

type Tab = 'live' | 'scorecard' | 'predict' | 'leaderboard' | 'chat' | 'ask';
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'live', label: 'Live' },
  { value: 'scorecard', label: 'Scorecard' },
  { value: 'predict', label: 'Predict' },
  { value: 'leaderboard', label: 'Leaderboard' },
  { value: 'chat', label: 'Chat' },
  { value: 'ask', label: 'Ask' },
];

/**
 * The live match centre. Phones get one column: scoreboard, then tabs. From 1024 px the ball-by-ball feed stays
 * on the left under the scoreboard and the tabs move to the right, so nothing live is ever hidden behind a tab.
 */
export function MatchCentre({ matchId }: { matchId: string }) {
  const feed = useMatchFeed(matchId);
  const card = useScorecard(matchId, feed.lastSeq);
  const wide = useMediaQuery('(min-width: 1024px)');
  const [tab, setTab] = useState<Tab>('live');
  const activeTab: Tab = wide && tab === 'live' ? 'predict' : tab;

  const lastBall = feed.balls.at(-1);
  const thisOver = useMemo(
    () =>
      lastBall ? feed.balls.filter((b) => b.innings === lastBall.innings && b.over === lastBall.over) : [],
    [feed.balls, lastBall],
  );

  if (feed.loadError?.status === 404) {
    return (
      <Alert className="mx-auto max-w-md">
        <AlertTitle>There’s no match called “{matchId}”.</AlertTitle>
        <AlertDescription>
          <Link href="/match/demo" className="underline underline-offset-4">
            Open the live demo match
          </Link>
        </AlertDescription>
      </Alert>
    );
  }

  const loading = !feed.detail && !feed.loadError;
  const liveFeed = (
    <BallFeed
      balls={feed.balls}
      overResults={feed.overResults}
      summaries={feed.summaries}
      loading={loading}
    />
  );
  const offlineOvers = feed.status === 'offline' && card.sheet?.asOf ? card.sheet.asOf.overs : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start lg:gap-6">
      <BallAnnouncer lastBall={lastBall} ready={!!feed.detail} />
      <div className="space-y-4">
        <Scoreboard
          detail={feed.detail}
          lastBall={lastBall}
          thisOver={thisOver}
          sheet={card.sheet}
          status={feed.status}
          staleOvers={offlineOvers}
        />
        {feed.loadError && (
          <Alert variant="destructive">
            <AlertTitle>The match didn’t load.</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-3">
              {feed.loadError.message}
              <Button size="sm" variant="outline" onClick={feed.retry}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {wide && (
          <section aria-labelledby="feed-title">
            <h2 id="feed-title" className="mb-2 font-board text-xl font-semibold">
              Ball by ball
            </h2>
            {liveFeed}
          </section>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setTab(v as Tab)} className="gap-3 lg:sticky lg:top-4">
        <div className="sticky top-0 z-10 -mx-4 bg-background/95 px-4 backdrop-blur lg:static lg:mx-0 lg:px-0">
          <TabsList
            variant="line"
            className="h-11! w-full justify-start overflow-x-auto [scrollbar-width:none]"
            aria-label="Match sections"
          >
            {TABS.filter((t) => !(wide && t.value === 'live')).map((t) => (
              <TabsTrigger key={t.value} value={t.value} className="flex-none px-3 text-[0.95rem]">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {!wide && <TabsContent value="live">{liveFeed}</TabsContent>}
        <TabsContent value="scorecard">
          <ScorecardView
            sheet={card.sheet}
            error={card.error}
            offline={card.offline || feed.status === 'offline'}
          />
        </TabsContent>
        <TabsContent value="predict">
          <PredictPanel
            matchId={matchId}
            detail={feed.detail}
            lastBall={lastBall}
            overResults={feed.overResults}
          />
        </TabsContent>
        <TabsContent value="leaderboard">
          <LeaderboardPanel entries={feed.leaderboard} />
        </TabsContent>
        <TabsContent value="chat" forceMount className="data-[state=inactive]:hidden">
          <ChatPanel matchId={matchId} messages={feed.chat} />
        </TabsContent>
        <TabsContent value="ask" forceMount className="data-[state=inactive]:hidden">
          <AskPanel matchId={matchId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
