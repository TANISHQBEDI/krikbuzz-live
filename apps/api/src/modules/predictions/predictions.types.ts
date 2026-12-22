import type { Bucket } from '@krikbuzz/shared';

export interface PredictionView {
  id: number;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: Bucket;
  /** null until the over has been scored. */
  points: number | null;
  createdAt: string;
}

export interface MyPredictionsResponse {
  predictions: PredictionView[];
  totalPoints: number;
  rank: number | null;
}
