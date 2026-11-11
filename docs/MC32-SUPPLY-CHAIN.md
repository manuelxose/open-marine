# MC-32 Open Marine supply-chain evidence

The owner excluded rights and legal authorization from project-phase acceptance:
those topics are `NOT_RUN` and do not prevent technical evaluation. The
historical `NOT_CLEARED` records below do not assert approval.
Run `node scripts/mc32-supply-chain.mjs inventory-check` to check only the
pinned npm lockfile and matching SBOM; it does not assess non-npm artifacts.

Status: `SOURCE_IP_CLEARANCE = NOT_CLEARED`, `LICENSING_RIGHTS_GRANTED = false`;
redistribution and deployment approval are not established by this inventory.
Decision owner: project owner and legal counsel. No authorization is inferred from
repository access, a lockfile license field, or the presence of a notice.

## Inventory and gate

`mc32-open-marine.cdx.json` is generated from the root npm v3 lockfile using
`node scripts/mc32-supply-chain.mjs sbom`. It includes every non-root lockfile
entry, including workspace links and workspace entries; these are locations, not
a deduplicated package count. A workspace link is resolved to its lockfile target
for version and license, while its own location remains its BOM reference. The
inventory records npm source and integrity values where the lockfile provides them.
Missing metadata is left missing or explicitly `UNKNOWN`. It is not a complete
bill of materials for operating systems, containers, Python or external chart data.

Run `node scripts/mc32-supply-chain.mjs` from the repository root. The gate reads
the persisted BOM, compares it to a fresh lockfile-derived inventory, flags an
unreviewed lockfile digest, missing package identity/license or notices, tracked or
unignored binary files, firmware or Pico 2 source paths, and any claimed cleared status. An optional notice register
can be supplied as the second argument after the BOM path: a JSON object mapping
each lockfile path to a nonempty notice string. This checks presence only; it does
not verify the notice, determine legal obligations, or grant rights. No reviewed
legal notice register has been supplied. `node --test scripts/mc32-supply-chain.test.mjs`
tests the actual lockfile and negative mutations. A previous 840-entry lockfile
produced 893 findings, including 39 firmware-source paths; the current npm
inventory contains 852 entries. The historical rights-oriented check is not part
of project-phase acceptance. Its findings are not a legal classification of any
individual package.

## Relevant material outside the npm inventory

| Component                               | Evidence and version/source                                                                                                          | Rights / obligations / decision                                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open Marine source and seven workspaces | This repository, local Git revision and workspace manifests                                                                          | Authorship, contributions and redistribution rights require review; root/workspace metadata does not establish ownership. **NOT_CLEARED**.                       |
| npm dependencies                        | Root `package-lock.json`; recorded versions, sources and integrity where supplied                                                    | Each license and any required notices need review against actual upstream material. Missing metadata and missing notice evidence block release. **NOT_CLEARED**. |
| Material Symbols asset                  | `marine-instrumentation-ui/public/assets/icons/MATERIAL_SYMBOLS_NOTICE.md` identifies Google Material Symbols, Apache-2.0 and source | The notice is evidence for this asset only; verify source, complete license and redistribution obligations. **NOT_CLEARED**.                                     |
| Signal K container                      | `signalk-runtime/docker-compose.yml` references `signalk/signalk-server:v2.22.1`                                                     | Tag is not a digest or complete image inventory. Verify exact image, included software and licenses. **NOT_CLEARED**.                                            |
| Tile server image and OS packages       | `marine-tile-server/Dockerfile` uses `node:18-slim` and installs Python, make and g++ without pinned package versions                | Resolve image digest, package versions, upstream licenses and notices. **NOT_CLEARED**.                                                                          |
| Copernicus Python tooling               | `marine-chart-engine/scripts/requirements-copernicus.txt` specifies version ranges                                                   | No resolved, transitive Python lock or SBOM is established. Resolve versions and review their licenses and notices. **NOT_CLEARED**.                             |
| Charts, data and hardware or firmware   | May be installed separately at runtime; this inventory does not establish their exact content                                        | Source, use rights, redistribution restrictions, binary provenance and versions require separate evidence. **NOT_VERIFIED / NOT_CLEARED**.                       |

The binary scan covers Git-tracked and non-ignored files with selected executable
and firmware extensions; it is not an exhaustive detector for embedded binaries,
ignored files, containers, runtime downloads, or hardware. No hardware, image or
legal approval is asserted.

## Dependency audit, 2026-11-10

Earlier triage recorded two production findings: critical MapLibre GL JS
(GHSA-jrc7-96c5-q579) and moderate fast-xml-parser (GHSA-gh4j-gqv2-49f6).
The earlier report proposed major upgrades and had not established reachability.
Compatible updates had addressed earlier proxy-addr, body-parser, qs, multer and
Angular production findings. This historical assessment is preserved separately
from the current lockfile audit below.

At the current locked revision, `npm audit --omit=dev` reports zero findings.
The full audit reports 21 moderate findings and no high or critical findings.
The earlier assessment reported 38 findings (25 moderate, 11 high and 2 critical).
Angular build and CLI were updated within Angular 21, with targeted transitive,
Vitest and PostCSS updates; no lifecycle scripts were run for the last update.
Remaining advisories include paths for which npm proposes Angular 22 or a major
typescript-eslint downgrade. Reachability and remediation still require review;
counts can change as advisories are published. This is not a security clearance.

An `npm audit fix --dry-run --json` on 2026-11-11 proposed 43 changes and 12
additions, including `@hono/node-server` 1.19.14 to 2.1.7. It was not applied:
the broad lockfile and major-version changes require compatibility and supply
review rather than being treated as a verified patch. The dry run does not
predict a completed audit or licensing clearance.

Files under `vendor`, `third-party`, `third_party` and `external` directories
are now flagged for review, including extensionless files and source code. Other
locations and binary signatures remain outside this path-based check.
Source and build scripts under `firmware` or `pico2` are also enumerated for
review. This is a path-and-extension scan, not a complete inventory of deployed
firmware, its provenance or its legal rights.
