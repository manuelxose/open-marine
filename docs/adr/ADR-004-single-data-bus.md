# ADR-004: Signal K is the only instrument data bus

- Status: Accepted; the deviations were removed in M3b
- Date: 2026-12-07

## Context

Instrument values reach the UI from Signal K, but the diagnostics page can also inject simulated
samples straight into the datapoint store (`injectToStore`) and shows a mock scenario catalogue. A
UI tested that way is not the UI that runs on the boat, and a gauge can look healthy while the real
path is broken.

## Decision

- Every instrument value the UI shows comes from a Signal K path declared in the contract's
  `PATHS`, in SI units.
- Simulators, the bench and the autopilot publish to Signal K like real sensors. Nothing writes to
  the UI stores from outside the Signal K client.
- The bench API (:4100) carries only scenario control and run status, never instrument values.

## Consequences

- Testing "every instrument works" means running a scenario that publishes every path the catalogue
  uses and checking each tile. M3 adds that scenario (`full-sensor`) and the e2e test.
- The diagnostics page needs Signal K running to show data; without it the page says so instead of
  faking data.
- M3b removed the deviations: the diagnostics page's local scenario catalogue, offline engine and
  `injectToStore`, and the autopilot service's local fallback, which published fake autopilot state
  when :3990 was unreachable.
