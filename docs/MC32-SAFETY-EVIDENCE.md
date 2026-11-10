# MC-32 PILOT safety evidence

These are software test mappings, not a physical safety case. Physical acceptance
for every row is **BLOCKED**, pending a qualified independent assessment and an
approved test bench with independent protection. No unattended remote control is
authorized by these tests.

| Hazard / requirement | Software contract and executable evidence | Physical verification still required |
| --- | --- | --- |
| Control loop stalls / independent watchdog must remove power | `Watchdog.check`, `src/__tests__/watchdog.test.ts`: software callback trips after a missed heartbeat. | Demonstrate independent hardware watchdog and actuator power isolation under processor and communication failure. |
| Emergency stop / stop steering | `evaluateFaults`, `src/__tests__/safety.test.ts`: simulated input produces a latched-fault request. | Demonstrate independently wired physical emergency stop and measured actuator isolation. Simulation stop is not a physical emergency stop. |
| Loss of supply or excessive current / safe power-loss response | `evaluateFaults`, `src/__tests__/safety.test.ts`: low-voltage and overcurrent inputs request faults. | Measure behavior during power interruption, restoration, and actuator supply isolation. |
| Sensor or communication loss / safe degraded mode | `evaluateFaults`, `src/__tests__/safety.test.ts`: heading loss faults; wind and GPS loss request demotion. | Verify end-to-end loss detection timing, helm behavior and safe degraded state on the approved system. |
| Re-engagement following a fault / controlled recovery | `StateMachine`, `src/__tests__/state-machine.test.ts`: fault prevents engagement until explicit clear. | Demonstrate recovery procedure and independent qualified approval, including persisting physical hazards. |
| Loss of manual control / manual steering override | No software test establishes a mechanical override. | Demonstrate manual steering override under load, including loss of electrical power. |
| Actuation without prerequisites / deny command | `CommandApi`, `src/__tests__/command-api-sim-reset.test.ts`: HTTP commands are denied. `Engine.start`, `src/__tests__/tuning.test.ts`: physical and HIL motors are denied before initialization. | Independently verify complete command authorization, isolation, supervision and operating limits before any physical control. Standalone backend use is outside this engine gate. |

Tests exercise code or simulated inputs only; they do not prove contactor operation,
mechanical freedom, onboard wiring, installation, human procedures, or certification.
