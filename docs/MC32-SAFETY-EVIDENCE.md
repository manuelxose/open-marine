# MC-32 PILOT safety evidence

`PILOT_SAFETY_GATE = NOT_RUN` (deferred to the physical phase; not authorization to operate hardware). This is a requirements-to-evidence matrix, not
an approved physical safety case. The Embarcarte `step` model is isolated test
code: its boolean inputs and authorization are assumptions, not authenticated
signals, and it has no connection to the engine or an actuator. Open Marine unit
tests exercise individual software functions, not the complete installation.
All physical tests below are **PHYSICAL_TEST_NOT_RUN**.

In the isolated simulator, the signed `safety-stop` action requires its own
grant, disables simulated drive, sets the simulated emergency-stop flag and
stops the simulator clock. `authenticated-simulation.test.ts` verifies denial,
acceptance and replay rejection. This does not operate a physical stop circuit.
The same interface now requires separate signed grants for `observe` and
`configure`; configuration is rejected while the simulated stop is active.
The tests verify authorization, payload bounds, replay and the resulting state.

| Hazard and requirement | Contract / injected failure | Expected inhibition and actual software evidence | Physical evidence required / status |
| --- | --- | --- | --- |
| Main application failure: prevent uncontrolled steering | Model `step`: `application = false`; simulated restart latched | Model latches and denies commands; restart test assumes latched start. `embarcarte/scripts/mc32-safety-simulation.test.mjs`. This does not establish engine behavior on process death. | Independent watchdog and isolation during processor/process failure; instrumented bench timing. **NOT_RUN**. |
| Network loss: inhibit unsafe remote operation | Model `communications = false` | Model latches and denies commands; same simulation test. No end-to-end network-failure timing established. | Inject link loss on representative system, measure resulting helm and isolation. **NOT_RUN**. |
| Sensor loss: prevent steering on invalid heading | `evaluateFaults`: heading invalid while engaged; model `gnss = false` | Engine unit test requests a fault for engaged heading loss; wind/GPS loss may instead demote. Heading loss in standby returns no fault. Model GNSS loss latches. `marine-autopilot-engine/src/__tests__/safety.test.ts`; Embarcarte simulation test. | Inject sensor and signal loss, measure detection, steering and degraded modes. **NOT_RUN**. |
| Stale or inconsistent observations: do not steer on them | Model `observationsFresh = false` or `observationsConsistent = false` | Model latches and denies commands; Embarcarte simulation test. This does not prove engine freshness enforcement. | Verify actual sensor age limits, failure detection and steering response under representative faults. **NOT_RUN**. |
| Invalid commands: reject unsafe input | Model unrecognized command type | Model latches and denies; Embarcarte simulation test. This does not prove all engine command validation. | Verify complete command path and limits on protected bench. **NOT_RUN**. |
| Unauthorized operation: reject command | Model `authorized = false`; HTTP forged bearer and unauthenticated reset | Model latches; `command-api-sim-reset.test.ts` checks HTTP 403. Existing HTTP denial is not an authenticated operational command interface. | Verify complete identity, authorization, isolation and supervision for an approved system. **NOT_RUN**. |
| Manual override: human can regain control | Model `manual-override` request | Model latches and denies subsequent simulated commands; Embarcarte simulation test. No mechanical override is exercised. | Demonstrate independent manual takeover under load and loss of electrical power. **NOT_RUN**. |
| Emergency stop: stop steering independently | Model `software-stop`; `evaluateFaults` with simulated `emergencyStop = true` | Model latches; engine fault evaluator returns `emergency-stop` even in standby (`safety.test.ts`). HTTP/software stop is not an independent physical E-stop. | Inspect rated independent stop and isolation circuit; measure actuator isolation under applicable loads. **NOT_RUN**. |
| Watchdog timeout: remove unsafe drive | Model `watchdog = false`; software `Watchdog.check` with missed heartbeat | Model latches; `watchdog.test.ts` verifies a callback after timeout and rearming. It does not demonstrate independent power removal. | Demonstrate independent hardware watchdog and timed actuator isolation with processor and communications faults. **NOT_RUN**. |
| Fault recovery: prevent automatic unsafe re-engagement | Model healthy/failed recovery; `StateMachine` fault and explicit clear | Model requires healthy inputs and explicit authorized recovery; `state-machine.test.ts` prevents engagement while faulted and clears explicitly to standby. Model authorization is synthetic. | Verify recovery procedure, persistent hazards, interlocks and qualified independent approval. **NOT_RUN**. |
| Power loss/restoration or excess current: safe power behavior | `evaluateFaults` with simulated low voltage or overcurrent; model missing hardware prerequisites | Engine test checks fault reasons; model denies when prerequisites are false. Neither test removes supply or proves isolation. | Measure supply interruption, restoration and isolation under representative loads. **NOT_RUN**. |
| Actuator isolation: prevent physical movement without prerequisites | `Engine.start` with physical/HIL backend and simulated motor injection | `tuning.test.ts` verifies these engine startup paths reject physical/HIL backends and injected physical motor. This is not an OS-wide hardware access control. | Inspect independent rated isolation, wiring, mechanical freedom and load testing; verify whole deployed system. **NOT_RUN**. |

Executed locally: `node --test scripts/mc32-safety-simulation.test.mjs` in
Embarcarte: **15 passed**. In `marine-autopilot-engine`,
`node --import tsx --test src/__tests__/watchdog.test.ts src/__tests__/safety.test.ts src/__tests__/state-machine.test.ts src/__tests__/command-api-sim-reset.test.ts src/__tests__/tuning.test.ts`:
**22 passed**. Results are software-only; they are not certification, approval,
timing evidence, a physical safe state, or authorization to actuate hardware.
Blocking known backend startup paths does not prevent another operating-system
process from accessing hardware. The responsible closure authority is a qualified
independent human safety engineer with the installation owner and an approved,
protected test bench. No unattended remote operation is authorized by these tests.
