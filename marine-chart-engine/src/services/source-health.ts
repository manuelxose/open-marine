import type { RequestHandler } from 'express';

export interface SourceHealth {
  id: string;
  requests: number;
  lastSuccessAt?: string;
  lastErrorAt?: string;
  lastError?: string;
}

/** Remembers how the last request to each data feed ended, for the diagnostics view. */
export class SourceHealthTracker {
  private readonly sources = new Map<string, SourceHealth>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Middleware for the routes of one feed. The error handler leaves its message in `res.locals`. */
  track(id: string): RequestHandler {
    const state: SourceHealth = { id, requests: 0 };
    this.sources.set(id, state);
    return (_req, res, next) => {
      res.on('finish', () => {
        const at = new Date(this.now()).toISOString();
        state.requests += 1;
        if (res.statusCode >= 500) {
          state.lastErrorAt = at;
          state.lastError = typeof res.locals['errorMessage'] === 'string'
            ? res.locals['errorMessage']
            : `HTTP ${res.statusCode}`;
        } else if (res.statusCode < 400) {
          // 4xx is a bad request from the caller, not a fault of the feed.
          state.lastSuccessAt = at;
        }
      });
      next();
    };
  }

  snapshot(): SourceHealth[] {
    return [...this.sources.values()].map((source) => ({ ...source }));
  }
}
