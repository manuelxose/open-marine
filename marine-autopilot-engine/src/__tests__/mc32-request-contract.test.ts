import { strict as assert } from "node:assert";
import { createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  validateMc32SimulationRequest,
  MC32_SIMULATION_REQUEST_CONTRACT,
  MC32_SIMULATION_VERSION,
} from "@omi/marine-data-contract";
import { AuthenticatedSimulation } from "../sim/authenticated-simulation.js";

test("shared request contract rejects mutations on the authenticated simulator path", () => {
  const key = randomBytes(32);
  const now = 1_000_000;
  const sim = new AuthenticatedSimulation(
    new Map([
      [
        "operator",
        { key, actions: ["observe", "configure"], expiresAt: now + 60000 },
      ],
    ]),
    { latitude: 0, longitude: 0 },
    () => now,
    undefined,
    () => true,
  );
  const context = {
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    actions: ["configure" as const],
    now,
  };
  let sequence = 0;
  const fresh = () => ({
    version: 1,
    deviceId: sim.deviceId,
    epoch: sim.epoch,
    scope: "isolated-simulator",
    issuedAt: now,
    nonce: (++sequence).toString(16).padStart(32, "0"),
    latitude: 1,
    longitude: 2,
    action: "configure",
    cruiseSpeedKt: 4,
    trueWindDirDeg: 20,
    trueWindSpeedKt: 10,
  });
  const initial = { ...fresh(), action: "observe" } as Record<string, unknown>;
  delete initial.cruiseSpeedKt;
  delete initial.trueWindDirDeg;
  delete initial.trueWindSpeedKt;
  const initialPayload = JSON.stringify(initial);
  const session = sim.openSession(
    "operator",
    initialPayload,
    createHmac("sha256", key)
      .update("operator\0")
      .update(initialPayload)
      .digest(),
    1,
    MC32_SIMULATION_VERSION,
  ).session;
  assert.ok(session);
  const execute = (request: unknown) => {
    const payload = JSON.stringify(request);
    return sim.execute(
      "operator",
      payload,
      createHmac("sha256", key)
        .update("operator\0")
        .update(payload)
        .update("\0")
        .update(session.id)
        .digest(),
      session.id,
    );
  };
  assert.equal(
    MC32_SIMULATION_REQUEST_CONTRACT,
    "org.openmarine.mc32.simulation-request",
  );
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ version: undefined }, "INVALID_PAYLOAD"],
    [{ extra: true }, "INVALID_PAYLOAD"],
    [{ version: 2 }, "FORBIDDEN"],
    [{ deviceId: "wrong" }, "FORBIDDEN"],
    [{ epoch: "wrong" }, "FORBIDDEN"],
    [{ scope: "hardware" }, "FORBIDDEN"],
    [{ issuedAt: now - 30001 }, "STALE_OR_INVALID"],
    [{ nonce: "bad" }, "STALE_OR_INVALID"],
    [{ latitude: 91 }, "INVALID_PAYLOAD"],
    [{ longitude: -181 }, "INVALID_PAYLOAD"],
    [{ cruiseSpeedKt: -1 }, "INVALID_PAYLOAD"],
    [{ trueWindDirDeg: 360 }, "INVALID_PAYLOAD"],
    [{ trueWindSpeedKt: 101 }, "INVALID_PAYLOAD"],
  ];
  assert.equal(execute(fresh()), "OK");
  const position = () => {
    const observation = { ...fresh(), action: "observe" } as Record<
      string,
      unknown
    >;
    delete observation.cruiseSpeedKt;
    delete observation.trueWindDirDeg;
    delete observation.trueWindSpeedKt;
    return JSON.parse(execute(observation)).state;
  };
  for (const [defect, reason] of cases) {
    assert.equal(execute({ ...fresh(), latitude: 3, longitude: 4 }), "OK");
    const restored = fresh();
    const mutated = JSON.parse(JSON.stringify({ ...restored, ...defect }));
    const before = position();
    assert.equal(validateMc32SimulationRequest(mutated, context), reason);
    assert.equal(execute(mutated), reason);
    assert.deepEqual(position(), before);
    assert.equal(validateMc32SimulationRequest(restored, context), null);
    assert.equal(execute(restored), "OK");
    assert.notDeepEqual(position(), before);
  }
  const valid = fresh();
  const payload = JSON.stringify(valid);
  const before = position();
  assert.equal(
    sim.execute("operator", payload, randomBytes(32)),
    "UNAUTHENTICATED",
  );
  assert.equal(
    sim.execute("unknown", payload, randomBytes(32)),
    "UNAUTHENTICATED",
  );
  const unsupported = { ...valid, action: "physical-actuation" } as Record<
    string,
    unknown
  >;
  delete unsupported.cruiseSpeedKt;
  delete unsupported.trueWindDirDeg;
  delete unsupported.trueWindSpeedKt;
  assert.equal(execute(unsupported), "FORBIDDEN");
  assert.deepEqual(position(), before);
  assert.equal(execute(valid), "OK");
  assert.equal(execute({ ...fresh(), latitude: 5, longitude: 6 }), "OK");
  const after = position();
  assert.equal(execute(valid), "REPLAY");
  assert.deepEqual(position(), after);
  assert.equal(execute(fresh()), "OK");
});
