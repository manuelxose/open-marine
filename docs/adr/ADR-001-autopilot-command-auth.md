# ADR-001: Autopilot commands need a bearer token

- Status: Accepted, implemented in M1 (manuelxose/open-marine#16)
- Date: 2026-12-07

## Context

The autopilot command API (:3990) moves the rudder. Before MC-32 it accepted any request from the
LAN. The MC-32 branch made it loopback-only and GET-only, which was safe but broke the UI and the
simulation bench. MC-32 also has versioned HMAC sessions (`sim/authenticated-simulation.ts`); they
need keys provisioned per principal and a signature on every request, and a browser cannot keep
such a key secret.

## Decision

- Reads (`GET`) stay open.
- Every `POST`/`PUT` needs `Authorization: Bearer <AP_API_TOKEN>`. The server compares SHA-256
  digests with `timingSafeEqual`.
- No configured token rejects every command (fail closed). The CLI then generates a token for that
  run and logs it.
- `AP_API_HOST` defaults to `127.0.0.1`; a Raspberry install sets `0.0.0.0` in `config/omi.env` so
  tablets on the boat LAN can reach it.
- Clients: the UI stores the token per device (Settings → Connections); the bench and
  `hil-control.sh` read it from `config/omi.env`.
- The HMAC sessions remain for the isolated simulator and the cross-repo contract with Embarcarte.

## Consequences

- One shared secret per boat: anyone with it can command the autopilot. Rotation means editing
  `omi.env` and re-entering it on each device.
- The token travels in clear over plain HTTP on the LAN. Acceptable on a private boat network; TLS
  is a hardening item (M8).
- `requireSimulatedMotor` is a separate gate: no token makes a physical motor backend start.
