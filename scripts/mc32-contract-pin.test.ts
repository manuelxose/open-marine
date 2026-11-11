import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

test("shared package matches the reviewed fingerprint and its distribution is fresh", async () => {
  const app = process.env.MC32_EMBARCARTE_PATH;
  assert.ok(app, "MC32_EMBARCARTE_PATH is required");
  const { assertContractFingerprint, assertContractDistribution } =
    await import(
      pathToFileURL(resolve(app, "scripts/mc32-contract-pin.mjs")).href
    );
  const { sha256 } = JSON.parse(
    readFileSync(resolve(app, "scripts/mc32-contract-pin.json"), "utf8"),
  );
  const repository = resolve(".");
  const temp = mkdtempSync(join(tmpdir(), "mc32-pin-"));
  try {
    assertContractFingerprint(repository, sha256);
    const fresh = join(temp, "fresh");
    execFileSync(
      process.execPath,
      [
        resolve("node_modules/typescript/bin/tsc"),
        "-p",
        resolve("marine-data-contract/tsconfig.json"),
        "--outDir",
        fresh,
      ],
      { stdio: "pipe" },
    );
    assertContractDistribution(resolve("marine-data-contract/dist"), fresh);

    const fixture = join(temp, "fixture");
    const fixturePackage = join(fixture, "marine-data-contract");
    mkdirSync(fixturePackage, { recursive: true });
    cpSync(resolve("marine-data-contract/src"), join(fixturePackage, "src"), {
      recursive: true,
    });
    for (const name of ["package.json", "tsconfig.json"])
      copyFileSync(
        resolve("marine-data-contract", name),
        join(fixturePackage, name),
      );
    copyFileSync(
      resolve("package-lock.json"),
      join(fixture, "package-lock.json"),
    );
    assertContractFingerprint(fixture, sha256);
    const source = join(fixturePackage, "src", "mc32-simulation.ts");
    const original = readFileSync(source);
    writeFileSync(source, original.toString("utf8").replace(/\r?\n/g, "\r\n"));
    assertContractFingerprint(fixture, sha256);
    writeFileSync(source, original);
    appendFileSync(source, "\n// incompatible mutation\n");
    assert.throws(
      () => assertContractFingerprint(fixture, sha256),
      /INCOMPATIBLE_CONTRACT_FINGERPRINT/,
    );
    writeFileSync(source, original);
    assertContractFingerprint(fixture, sha256);
    writeFileSync(source, Buffer.from([0xff]));
    assert.throws(() => assertContractFingerprint(fixture, sha256));
    writeFileSync(source, original);
    assertContractFingerprint(fixture, sha256);
    const lockPath = join(fixture, "package-lock.json");
    const lock = readFileSync(lockPath);
    appendFileSync(lockPath, " ");
    assert.throws(
      () => assertContractFingerprint(fixture, sha256),
      /INCOMPATIBLE_CONTRACT_FINGERPRINT/,
    );
    writeFileSync(lockPath, lock);
    assertContractFingerprint(fixture, sha256);

    const stale = join(temp, "stale");
    cpSync(fresh, stale, { recursive: true });
    assertContractDistribution(stale, fresh);
    const artifact = join(stale, "mc32-simulation.js");
    const output = readFileSync(artifact);
    appendFileSync(artifact, "\n// stale artifact\n");
    assert.throws(
      () => assertContractDistribution(stale, fresh),
      /STALE_CONTRACT_DISTRIBUTION/,
    );
    writeFileSync(artifact, output);
    assertContractDistribution(stale, fresh);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
