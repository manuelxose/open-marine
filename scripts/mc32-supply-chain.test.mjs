import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  check,
  checkNpmInventory,
  inventory,
  sbom,
} from "./mc32-supply-chain.mjs";

const text = readFileSync("package-lock.json", "utf8");
const lock = JSON.parse(text);
const actualBom = JSON.parse(
  readFileSync("docs/mc32-open-marine.cdx.json", "utf8"),
);

test("persisted SBOM accounts for every locked workspace and package entry", () => {
  assert.deepEqual(actualBom, sbom(lock));
  assert.equal(
    actualBom.components.length,
    Object.keys(lock.packages).length - 1,
  );
  assert.equal(inventory(lock).filter((entry) => entry.link).length, 6); // six workspaces
});

test("npm inventory check detects lock or SBOM mutations without assessing rights", () => {
  assert.deepEqual(checkNpmInventory({ lockText: text, bom: actualBom }), []);
  assert.ok(
    checkNpmInventory({
      lockText: text,
      bom: actualBom,
      expectedHash: "bad",
    }).includes("UNREVIEWED_DEPENDENCY_INVENTORY"),
  );
  const altered = structuredClone(actualBom);
  altered.components.pop();
  assert.ok(
    checkNpmInventory({ lockText: text, bom: altered }).includes(
      "INCONSISTENT_SBOM",
    ),
  );
  assert.ok(
    check({ lockText: text, bom: actualBom }).some((failure) =>
      failure.startsWith("MISSING_NOTICE:"),
    ),
  );
});

test("gate rejects omitted components, unreviewed lockfile, binary and clearance", () => {
  const bad = structuredClone(actualBom);
  bad.components.pop();
  const failures = check({
    lockText: text,
    bom: bad,
    expectedHash: "different",
    files: ["new/firmware.bin"],
    clearance: "CLEARED",
  });
  for (const code of [
    "INCONSISTENT_SBOM",
    "UNREVIEWED_DEPENDENCY_INVENTORY",
    "INCORRECT_CLEARANCE_STATE",
    "UNREVIEWED_BINARY:new/firmware.bin",
  ])
    assert.ok(failures.includes(code));
  assert.ok(failures.some((failure) => failure.startsWith("MISSING_NOTICE:")));
  for (const file of ["vendor/new-firmware", "vendor/library.c"]) {
    assert.ok(
      check({ lockText: text, bom: actualBom, files: [file] }).includes(
        `UNREVIEWED_VENDOR_FILE:${file}`,
      ),
    );
  }
  for (const file of [
    "native/addon.node",
    "firmware/update.dfu",
    "package/image.tar",
  ]) {
    assert.ok(
      check({ lockText: text, bom: actualBom, files: [file] }).includes(
        `UNREVIEWED_BINARY:${file}`,
      ),
    );
  }
  for (const file of [
    "firmware/main.c",
    "marine-autopilot-engine/pico2/main.py",
    "scripts/pico2/hil-start.ps1",
  ]) {
    assert.ok(
      check({ lockText: text, bom: actualBom, files: [file] }).includes(
        `UNREVIEWED_FIRMWARE_SOURCE:${file}`,
      ),
    );
  }
  assert.ok(
    !check({
      lockText: text,
      bom: actualBom,
      files: ["docs/pico2/README.md"],
    }).some((failure) => failure.startsWith("UNREVIEWED_FIRMWARE_SOURCE:")),
  );
  assert.ok(
    failures.some((failure) =>
      failure.startsWith("MISSING_LICENSE_OR_IDENTITY:"),
    ),
  );
});

test("missing workspace targets fail closed", () => {
  const modified = structuredClone(lock);
  delete modified.packages[
    modified.packages["node_modules/marine-autopilot-engine"].resolved
  ];
  assert.throws(() => inventory(modified), /MISSING_WORKSPACE/);
});

test("CLI reports the actual Pico 2 source for review", () => {
  const result = spawnSync(
    process.execPath,
    ["scripts/mc32-supply-chain.mjs"],
    {
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 1);
  assert.ok(
    result.stderr
      .split(/\r?\n/)
      .includes(
        "UNREVIEWED_FIRMWARE_SOURCE:marine-autopilot-engine/pico2/main.py",
      ),
  );
});

test("CLI detects omission in an on-disk SBOM", () => {
  const dir = mkdtempSync(join(tmpdir(), "mc32-open-marine-bom-"));
  try {
    const bad = structuredClone(actualBom);
    bad.components.pop();
    const path = join(dir, "bad.json");
    writeFileSync(path, JSON.stringify(bad));
    const result = spawnSync(
      process.execPath,
      ["scripts/mc32-supply-chain.mjs", path],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /INCONSISTENT_SBOM/);
    const inventoryResult = spawnSync(
      process.execPath,
      ["scripts/mc32-supply-chain.mjs", "inventory-check", path],
      { encoding: "utf8" },
    );
    assert.equal(inventoryResult.status, 1);
    assert.match(inventoryResult.stderr, /INCONSISTENT_SBOM/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI uses the supplied notice register without implying clearance", () => {
  const dir = mkdtempSync(join(tmpdir(), "mc32-open-marine-notices-"));
  try {
    const [first, second] = inventory(lock).map((entry) => entry.path);
    const path = join(dir, "notices.json");
    writeFileSync(
      path,
      JSON.stringify({ [first]: "Example notice for test only" }),
    );
    const result = spawnSync(
      process.execPath,
      ["scripts/mc32-supply-chain.mjs", "docs/mc32-open-marine.cdx.json", path],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.ok(
      !result.stderr.split(/\r?\n/).includes(`MISSING_NOTICE:${first}`),
    );
    assert.ok(
      result.stderr.split(/\r?\n/).includes(`MISSING_NOTICE:${second}`),
    );
    assert.match(result.stderr, /legal clearance NOT_CLEARED/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
