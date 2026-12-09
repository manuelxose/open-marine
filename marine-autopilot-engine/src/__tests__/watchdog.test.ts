import { test } from "node:test";
import assert from "node:assert/strict";
import { Watchdog } from "../safety/watchdog.js";

test("software watchdog trips once after missed heartbeat and rearms on kick", () => {
  let now = 0;
  let trips = 0;
  const watchdog = new Watchdog(100, () => trips++, () => now);
  now = 100;
  watchdog.check();
  assert.equal(trips, 0);
  now = 101;
  watchdog.check();
  watchdog.check();
  assert.equal(trips, 1);
  assert.equal(watchdog.isTripped(), true);
  watchdog.kick();
  assert.equal(watchdog.isTripped(), false);
  now = 202;
  watchdog.check();
  assert.equal(trips, 2);
});
