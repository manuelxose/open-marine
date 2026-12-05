import { test } from "node:test";
import assert from "node:assert/strict";
import { getConfig } from "../config.js";

const withBackend = (value: string | undefined, run: () => void): void => {
  const previous = process.env["AP_MOTOR_BACKEND"];
  if (value === undefined) delete process.env["AP_MOTOR_BACKEND"];
  else process.env["AP_MOTOR_BACKEND"] = value;
  try {
    run();
  } finally {
    if (previous === undefined) delete process.env["AP_MOTOR_BACKEND"];
    else process.env["AP_MOTOR_BACKEND"] = previous;
  }
};

test("AP_MOTOR_BACKEND defaults to sim and accepts known backends", () => {
  withBackend(undefined, () => assert.equal(getConfig().motorBackend, "sim"));
  withBackend("serial", () => assert.equal(getConfig().motorBackend, "serial"));
});

test("AP_MOTOR_BACKEND rejects unknown or removed backends instead of falling back", () => {
  withBackend("gpio", () => assert.throws(() => getConfig(), /not supported/));
  withBackend("typo", () => assert.throws(() => getConfig(), /not supported/));
});
