import { test } from "node:test";
import assert from "node:assert/strict";
import { HilMotor } from "../actuators/backends/hil-backend.js";
import { SerialMotor } from "../actuators/backends/serial-backend.js";
import { GpioMotor } from "../actuators/backends/gpio-backend.js";
import { CanMotor } from "../actuators/backends/can-backend.js";
import { SimMotor } from "../actuators/backends/sim-backend.js";
import { SimWorld } from "../sim/sim-world.js";
import { Logger } from "../app/logger.js";
import type { DriveCommand, MotorController, MotorFeedback } from "../types.js";

test("physical backends reject activation without touching hardware", async () => {
  const log = new Logger("test", "error");
  const serial = new SerialMotor({ port: "unused", baud: 9600 }, log);
  const simulated = new SimMotor(
    new SimWorld({ startLat: 0, startLon: 0 }),
    log,
  );
  const hil = new HilMotor(serial, simulated, 0.1, 30_000, log);
  for (const motor of [serial, hil, new GpioMotor(log), new CanMotor(log)]) {
    await assert.rejects(
      motor.enable(),
      /Physical actuator operation is disabled/,
    );
    motor.command({ rudderDeg: 20, drive: 1 });
    assert.equal(motor.getFeedback().enabled, false);
  }
  await assert.rejects(
    serial.init(),
    /Physical actuator operation is disabled/,
  );
  await assert.rejects(hil.init(), /Physical actuator operation is disabled/);
});

// Historical HIL assertions are disabled while physical activation is blocked.
class FakeMotor implements MotorController {
  enabled = false;
  commands: DriveCommand[] = [];
  feedback: MotorFeedback = {
    rudderAngleDeg: undefined,
    motorCurrentA: undefined,
    enabled: false,
    clutch: false,
  };

  async init(): Promise<void> {}
  async enable(): Promise<void> {
    this.enabled = true;
    this.feedback.enabled = true;
    this.feedback.clutch = true;
  }
  async disable(): Promise<void> {
    this.enabled = false;
    this.feedback.enabled = false;
    this.feedback.clutch = false;
  }
  command(command: DriveCommand): void {
    this.commands.push(command);
  }
  heartbeat(): void {}
  getFeedback(): MotorFeedback {
    return this.feedback;
  }
  async shutdown(): Promise<void> {
    await this.disable();
  }
}

test.skip("HIL mirrors rudder to simulation and caps physical PWM at 10%", async () => {
  const physical = new FakeMotor();
  const simulated = new FakeMotor();
  simulated.feedback.rudderAngleDeg = 4;
  const now = 1_000;
  const hil = new HilMotor(
    physical,
    simulated,
    0.1,
    30_000,
    new Logger("hil-test", "error"),
    () => now,
  );

  await hil.init();
  await hil.enable();
  hil.command({ rudderDeg: 20, drive: 0.8 });

  assert.deepEqual(physical.commands.at(-1), { rudderDeg: 20, drive: 0.1 });
  assert.deepEqual(simulated.commands.at(-1), { rudderDeg: 20, drive: 0.8 });
  assert.equal(hil.getFeedback().rudderAngleDeg, 4);
});

test.skip("HIL latches timeout and stops after 30 seconds", async () => {
  const physical = new FakeMotor();
  const simulated = new FakeMotor();
  let now = 10_000;
  const hil = new HilMotor(
    physical,
    simulated,
    0.1,
    30_000,
    new Logger("hil-test", "error"),
    () => now,
  );

  await hil.init();
  await hil.enable();
  now += 30_000;
  hil.heartbeat(now);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(physical.enabled, false);
  assert.equal(simulated.enabled, false);
  assert.equal(hil.getFeedback().fault, "hil-session-timeout");
});
