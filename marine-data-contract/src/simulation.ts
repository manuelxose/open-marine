export type SimulationMode = "data" | "closed-loop";
export type SimulationControlObjective =
  | "heading"
  | "wind"
  | "waypoint"
  | "route"
  | "safety";
export type SimulationRunStatus =
  | "queued"
  | "running"
  | "passed"
  | "failed"
  | "aborted";
export type SimulationStepStatus = "pending" | "running" | "passed" | "failed" | "skipped";
export type SimulationChannelKind = "analog" | "digital" | "text" | "uart";
export type SimulationChannelQuality = "good" | "warn" | "bad" | "unknown";
export type SimulationEventKind =
  | "run"
  | "step"
  | "sample"
  | "assertion"
  | "injection"
  | "timeline"
  | "log"
  | "safe-state";
export type SimulationTimelineActionType =
  | "set"
  | "ramp"
  | "fault-enable"
  | "fault-disable"
  | "command"
  | "marker";

export interface SimulationScenarioExpectation {
  objective: SimulationControlObjective;
  summary: string;
  expectedMapBehavior: string;
  expectedAutopilotBehavior: string;
}

export interface SimulationRunOrigin {
  latitude: number;
  longitude: number;
  source: "live-gps" | "live-ais" | "fallback";
}

export interface SimulationRouteLeg {
  bearingDeg: number;
  distanceNm: number;
}

export interface SimulationBenchResetRequest {
  origin: { latitude: number; longitude: number };
  cruiseSpeedKt: number;
  trueWindDirDeg: number;
  trueWindSpeedKt: number;
  currentSetDeg?: number | undefined;
  currentDriftKt?: number | undefined;
  routeLegs?: SimulationRouteLeg[] | undefined;
  waypoint?: SimulationRouteLeg | undefined;
}

export interface SimulationParameterDefinition {
  id: string;
  label: string;
  type: "number" | "boolean" | "select";
  defaultValue: number | boolean | string;
  unit?: string | undefined;
  min?: number | undefined;
  max?: number | undefined;
  step?: number | undefined;
  options?: Array<{ label: string; value: string }> | undefined;
  group?: string | undefined;
}

export interface SimulationChannelDefinition {
  id: string;
  label: string;
  path?: string | undefined; // Signal K path if applicable
  kind: SimulationChannelKind;
  dimension: string;
  canonicalUnit: string;
  allowedUnits: string[];
  precision: number;
  range?: { min: number; max: number } | undefined;
  limits?: { low?: number | undefined; high?: number | undefined; criticalLow?: number | undefined; criticalHigh?: number | undefined } | undefined;
}

export interface SimulationTimelineAction {
  id: string;
  atSimulatedMs: number;
  type: SimulationTimelineActionType;
  channelId?: string | undefined;
  value?: number | boolean | string | undefined;
  durationMs?: number | undefined;
  label?: string | undefined;
}

export interface SimulationScenarioDefinition {
  id: string;
  version: string;
  name: string;
  description: string;
  category: "navigation" | "wind" | "motor" | "electricity" | "sensors" | "ais" | "system" | "safety";
  mode: SimulationMode;
  defaultDurationMs: number;
  defaultSpeed: number; // 0.25x–4x for data mode; 1x for closed-loop
  parameters: SimulationParameterDefinition[];
  channels: SimulationChannelDefinition[];
  timeline: SimulationTimelineAction[];
  tags: string[];
  expectation?: SimulationScenarioExpectation | undefined;
}

export interface SimulationScenarioDocument extends SimulationScenarioDefinition {
  isPreset: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SimulationStep {
  id: string;
  label: string;
  status: SimulationStepStatus;
  startedAtUtc?: string;
  completedAtUtc?: string;
  monotonicStartMs?: number;
  monotonicEndMs?: number;
  detail?: string;
}

export interface SimulationAssertionResult {
  id: string;
  label: string;
  passed: boolean;
  channelId?: string;
  expected: unknown;
  actual: unknown;
  atSimulatedMs: number;
  detail?: string;
}

export interface SimulationChannelSnapshot {
  channelId: string;
  value: unknown;
  unit: string;
  quality: SimulationChannelQuality;
  simulatedTimeMs: number;
}

export interface SimulationRun {
  id: string;
  scenarioId: string;
  scenarioVersion: string;
  status: SimulationRunStatus;
  mode: SimulationMode;
  speed: number;
  seed: number;
  parameters: Record<string, number | boolean | string>;
  origin?: SimulationRunOrigin | undefined;
  startedAtUtc: string;
  completedAtUtc?: string | undefined;
  simulatedTimeMs: number;
  steps: SimulationStep[];
  assertions: SimulationAssertionResult[];
  lastSequence: number;
  failureReason?: string | undefined;
  channelSnapshot?: SimulationChannelSnapshot[] | undefined;
}

export interface SimulationSample {
  channelId: string;
  value: unknown;
  quality: SimulationChannelQuality;
}

export interface SimulationSampleBatch {
  runId: string;
  tick: number;
  simulatedTimeMs: number;
  samples: SimulationSample[];
}

export interface SimulationEvent {
  id: string;
  runId: string;
  sequence: number;
  kind: SimulationEventKind;
  atSimulatedMs: number;
  atUtc: string;
  message: string;
  stepId?: string | undefined;
  channelId?: string | undefined;
  value?: unknown | undefined;
  assertion?: SimulationAssertionResult | undefined;
  payload?: Record<string, unknown> | undefined;
}

export interface SimulationRunSummary {
  id: string;
  scenarioId: string;
  status: SimulationRunStatus;
  startedAtUtc: string;
  completedAtUtc?: string | undefined;
  simulatedTimeMs: number;
  mode: SimulationMode;
  failureReason?: string | undefined;
}

export interface SimulationInjectionRequest {
  channelId: string;
  value: number | boolean | string;
  label?: string | undefined;
}

export interface SimulationArmResponse {
  token: string;
  expiresAtUtc: string;
  requiresPortsDisabled?: boolean | undefined;
}

export interface SimulationLeaseResponse {
  expiresAtUtc: string;
  remainingMs: number;
}
