import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { Request, RequestHandler, Response } from 'express';
import { SourceHealthTracker } from './source-health.js';

const finish = (handler: RequestHandler, statusCode: number, errorMessage?: string): void => {
  const res = Object.assign(new EventEmitter(), { statusCode, locals: errorMessage ? { errorMessage } : {} });
  handler({} as Request, res as unknown as Response, () => undefined);
  res.emit('finish');
};

test('source health keeps the last success and the last upstream failure of a feed', () => {
  let now = Date.parse('2026-12-10T20:00:00Z');
  const tracker = new SourceHealthTracker(() => now);
  const weather = tracker.track('weather');

  assert.deepEqual(tracker.snapshot(), [{ id: 'weather', requests: 0 }]);
  finish(weather, 200);
  now += 60_000;
  finish(weather, 503, 'Wind field upstream unavailable: Open-Meteo returned 503');
  finish(weather, 400); // the caller's mistake leaves the feed's state alone

  assert.deepEqual(tracker.snapshot(), [{
    id: 'weather',
    requests: 3,
    lastSuccessAt: '2026-12-10T20:00:00.000Z',
    lastErrorAt: '2026-12-10T20:01:00.000Z',
    lastError: 'Wind field upstream unavailable: Open-Meteo returned 503',
  }]);
});

test('source health falls back to the status code when no message was recorded', () => {
  const tracker = new SourceHealthTracker(() => 0);
  finish(tracker.track('tides'), 502);
  assert.equal(tracker.snapshot()[0]?.lastError, 'HTTP 502');
});
