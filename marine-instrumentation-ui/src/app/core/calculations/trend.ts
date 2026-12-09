/**
 * Pure calculation functions for marine data trends
 */
import { HistoryPoint } from '../models/datapoint.models';

/**
 * Filter points to a time window (last N seconds)
 */
export function filterToWindow(points: HistoryPoint[], windowMs: number): HistoryPoint[] {
  const now = Date.now();
  const cutoff = now - windowMs;
  return points.filter(p => p.timestamp >= cutoff);
}
