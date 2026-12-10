import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// The pinned lockfile is an inventory baseline, not legal clearance.
export const LOCK_SHA256 =
  "d7d8c18eac15f83190b58a984456fd4fb61d2404de2f44ba8c9fd7fbbe4fdf80";
const binary =
  /\.(?:exe|dll|so|dylib|bin|hex|elf|wasm|apk|uf2|node|a|lib|o|obj|zip|tar|gz|xz|7z|img|iso|dfu|deb|rpm)$/i;
const firmwareSource =
  /(?:^|\/)(?:firmware|pico2)\/.*\.(?:py|c|h|cpp|hpp|rs|ino|sh|ps1|mk|toml|json)$/i;
const digest = (text) => createHash("sha256").update(text).digest("hex");

export function inventory(lock) {
  if (lock.lockfileVersion !== 3 || !lock.packages?.[""])
    throw new Error("INVALID_LOCKFILE");
  return Object.entries(lock.packages)
    .filter(([path]) => path)
    .map(([path, record]) => {
      const target = record.link ? lock.packages[record.resolved] : record;
      if (!target) throw new Error(`MISSING_WORKSPACE:${path}`);
      const marker = "node_modules/";
      const fallback = path.includes(marker)
        ? path.slice(path.lastIndexOf(marker) + marker.length)
        : path;
      return {
        path,
        name: target.name || fallback,
        version: target.version,
        license: target.license,
        source:
          record.resolved ||
          (path.includes(marker) ? undefined : `workspace:${path}`),
        integrity: record.integrity,
        link: !!record.link,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path, "en"));
}

export function sbom(lock) {
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    version: 1,
    metadata: {
      component: {
        type: "application",
        name: lock.name,
        version: lock.version,
      },
    },
    components: inventory(lock).map((p) => ({
      type: "library",
      "bom-ref": p.path,
      name: p.name,
      ...(p.version ? { version: p.version } : {}),
      licenses: p.license ? [{ license: { name: p.license } }] : [],
      properties: [
        { name: "npm:lockfile:path", value: p.path },
        { name: "npm:resolved", value: p.source || "UNKNOWN" },
        { name: "npm:integrity", value: p.integrity || "UNKNOWN" },
        { name: "npm:workspace-link", value: String(p.link) },
      ],
    })),
  };
}

export function checkNpmInventory({
  lockText,
  bom,
  expectedHash = LOCK_SHA256,
}) {
  const failures = [];
  if (digest(lockText) !== expectedHash)
    failures.push("UNREVIEWED_DEPENDENCY_INVENTORY");
  if (JSON.stringify(bom) !== JSON.stringify(sbom(JSON.parse(lockText))))
    failures.push("INCONSISTENT_SBOM");
  return failures;
}

export function check({
  lockText,
  bom,
  files = [],
  notices = {},
  expectedHash = LOCK_SHA256,
  clearance = "NOT_CLEARED",
}) {
  const failures = checkNpmInventory({ lockText, bom, expectedHash });
  const lock = JSON.parse(lockText);
  if (clearance !== "NOT_CLEARED") failures.push("INCORRECT_CLEARANCE_STATE");
  for (const p of inventory(lock)) {
    if (!p.version || !p.license)
      failures.push(`MISSING_LICENSE_OR_IDENTITY:${p.path}`);
    if (typeof notices[p.path] !== "string" || !notices[p.path].trim())
      failures.push(`MISSING_NOTICE:${p.path}`);
  }
  for (const file of files.filter((path) => binary.test(path)))
    failures.push(`UNREVIEWED_BINARY:${file}`);
  for (const file of files.filter((path) => firmwareSource.test(path)))
    failures.push(`UNREVIEWED_FIRMWARE_SOURCE:${file}`);
  for (const file of files.filter((path) =>
    /(?:^|\/)(?:vendor|third[-_]party|external)\//i.test(path),
  ))
    failures.push(`UNREVIEWED_VENDOR_FILE:${file}`);
  return failures;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const lockText = readFileSync("package-lock.json", "utf8");
  const lock = JSON.parse(lockText);
  if (process.argv[2] === "sbom")
    process.stdout.write(`${JSON.stringify(sbom(lock), null, 2)}\n`);
  else if (process.argv[2] === "inventory-check") {
    const bom = JSON.parse(
      readFileSync(process.argv[3] || "docs/mc32-open-marine.cdx.json", "utf8"),
    );
    const failures = checkNpmInventory({ lockText, bom });
    for (const failure of failures) console.error(failure);
    console.error(
      `npm lockfile inventory: ${failures.length ? "FAIL" : "PASS"}; does not assess non-npm inventory or rights`,
    );
    if (failures.length) process.exitCode = 1;
  } else {
    const files = execFileSync(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
      { encoding: "utf8" },
    )
      .split("\0")
      .filter(Boolean);
    const bom = JSON.parse(
      readFileSync(process.argv[2] || "docs/mc32-open-marine.cdx.json", "utf8"),
    );
    const notices = process.argv[3]
      ? JSON.parse(readFileSync(process.argv[3], "utf8"))
      : {};
    if (!notices || typeof notices !== "object" || Array.isArray(notices)) {
      throw new Error("INVALID_NOTICE_REGISTER");
    }
    const failures = check({ lockText, bom, files, notices });
    for (const failure of failures) console.error(failure);
    console.error(
      `${inventory(lock).length} lockfile entries; ${failures.length} gate failures; legal clearance NOT_CLEARED`,
    );
    if (failures.length) process.exitCode = 1;
  }
}
