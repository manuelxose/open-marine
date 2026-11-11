# MC-32 isolated simulator interface, version 1

`AuthenticatedSimulation.execute` is an in-process test interface. It has no
network listener and cannot actuate physical hardware. Each instance generates
a device ID and epoch; an epoch also identifies the lifetime of a session.

The caller supplies a principal, a JSON request and an HMAC-SHA256 signature
over the principal, a zero byte and the exact JSON bytes. Keys, per-action
grants and expiry are installed by the test harness. Revocation removes the
principal. These credentials are synthetic and do not establish production
identity. All requests carry version `1`, device ID, epoch, scope
`isolated-simulator`, integer `issuedAt`, a 32-character lowercase hexadecimal
nonce, latitude and longitude. Unknown fields are rejected. Requests must be
within 30 seconds of the validated clock; a nonce can be used once per
authenticated principal in the instance epoch, including configuration and
recovery rejected by the safety-state checks. Restarts create a new epoch and
reject old requests.

| Action        | Required grant | Effect or response                                                                                                                                                        |
| ------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `observe`     | `observe`      | Returns JSON with version, device ID, epoch, caller capabilities, simulated state and stop flag.                                                                          |
| `configure`   | `configure`    | Sets simulated origin, cruise speed and true wind via the additional `cruiseSpeedKt`, `trueWindDirDeg`, `trueWindSpeedKt` fields. Refused while simulated stop is active. |
| `stop`        | `stop`         | Stops the simulator timer.                                                                                                                                                |
| `reset`       | `reset`        | Resets the simulated world at the requested origin.                                                                                                                       |
| `safety-stop` | `safety-stop`  | Disables simulated drive, sets its stop flag and stops the timer.                                                                                                         |

Coordinates and configuration values are finite and bounded. Unsupported
versions, instances, scopes, actions and grants return `FORBIDDEN`. Authentication
failure returns `UNAUTHENTICATED`; malformed data returns `INVALID_PAYLOAD`;
invalid time or nonce returns `STALE_OR_INVALID`; reused nonces return `REPLAY`;
configuration while stopped returns `SAFETY_STOP_ACTIVE`. Reset while stopped
requires a trusted simulation-only recovery-condition provider returning `true`;
an absent, unhealthy or failing provider returns `SAFETY_RECOVERY_DENIED`. The
provider is a test-harness input, not physical safety evidence. Successful mutations
return `OK`. The test suite `authenticated-simulation.test.ts` exercises the
enforcement path, including separate grants, incompatible versions, wrong
devices, stale commands, replay, configuration bounds and safety-stop behavior.
An HTTP stop is not an independently verified physical emergency stop.

The simulator also takes an independent simulation-health callback. On every
authenticated, validated, non-replayed request, a missing, failing or non-true
health result latches the simulated stop, disables simulated drive and stops
the simulation timer. Observe, stop and safety-stop remain available;
configuration is inhibited. Restoring health does not clear the latch: an
authorized reset also requires the separate recovery callback. Existing callers
must provide explicit healthy test input to use configuration or reset. Faults
are sampled at request boundaries; this is not an independent watchdog or a
continuous health monitor, and the callback is not evidence about hardware.

`executeContract` returns `org.openmarine.mc32.simulation-response` version 2.
Version 2 introduces `SAFETY_RECOVERY_DENIED`; clients expecting the closed
version 1 response contract must reject it. Callers must supply their expected
response version to `executeContract` or `executeSafetyContract`; missing or
incompatible versions return `INCOMPATIBLE_RESPONSE_VERSION` before dispatch
and do not consume the signed request nonce. Signed simulator requests and
`org.openmarine.mc32.simulated-safety-event` remain version 1.
