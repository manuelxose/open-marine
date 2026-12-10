import type {
  SimulationChannelDefinition,
  SimulationParameterDefinition,
  SimulationScenarioExpectation,
  SimulationScenarioDocument,
  SimulationTimelineAction,
} from "@omi/marine-data-contract";
import {
  AUTOPILOT_CHANNELS,
  CHARGING_CHANNELS,
  DEPTH_CHANNEL,
  ELECTRICAL_CHANNELS,
  ENGINE_CHANNELS,
  ENGINE_EXTRA_CHANNELS,
  ENV_CHANNELS,
  NAV_CHANNELS,
  NAV_EXTRA_CHANNELS,
  PERFORMANCE_CHANNELS,
  TANK_CHANNELS,
  WIND_CHANNELS,
} from "../core/channel-registry.js";

const now = new Date().toISOString();

const SEED_PARAM: SimulationParameterDefinition = {
  id: "seed",
  label: "Random Seed",
  type: "number",
  defaultValue: 42,
  min: 1,
  max: 9999,
  step: 1,
  group: "General",
};

const SPEED_PARAM: SimulationParameterDefinition = {
  id: "speed",
  label: "Simulation Speed",
  type: "number",
  defaultValue: 1,
  min: 0.25,
  max: 4,
  step: 0.25,
  unit: "x",
  group: "General",
};

const DURATION_PARAM: SimulationParameterDefinition = {
  id: "durationMs",
  label: "Duration",
  type: "number",
  defaultValue: 300_000,
  min: 30_000,
  max: 3_600_000,
  step: 60_000,
  unit: "ms",
  group: "General",
};

// Environment-only tunable parameters. Their ids match the keys read by `buildGeneratorOptions`
// in signal-generator.ts and by `buildResetRequest` in run-manager.ts, so changing them actually
// drives both the simulated signal AND the real autopilot engine's bench (speed/wind/current).
// There are no autopilot-target parameters here — engagement is always manual on the real engine.
const WIND_SPEED_PARAM: SimulationParameterDefinition = { id: "windSpeedKt", label: "True Wind Speed", type: "number", defaultValue: 12, min: 0, max: 50, step: 1, unit: "kt", group: "Wind" };
const WIND_DIR_PARAM: SimulationParameterDefinition = { id: "windDirDeg", label: "True Wind Direction", type: "number", defaultValue: 45, min: 0, max: 360, step: 1, unit: "deg", group: "Wind" };
const GUST_PROB_PARAM: SimulationParameterDefinition = { id: "gustProbability", label: "Gust Probability", type: "number", defaultValue: 0.2, min: 0, max: 1, step: 0.05, unit: "ratio", group: "Wind" };
const GUST_DELTA_PARAM: SimulationParameterDefinition = { id: "gustMaxDeltaKt", label: "Gust Max Delta", type: "number", defaultValue: 6, min: 0, max: 20, step: 0.5, unit: "kt", group: "Wind" };
const BOAT_SPEED_PARAM: SimulationParameterDefinition = { id: "boatSpeedKt", label: "Boat Speed", type: "number", defaultValue: 6.5, min: 0, max: 20, step: 0.5, unit: "kt", group: "Navigation" };
const COURSE_PARAM: SimulationParameterDefinition = { id: "courseDeg", label: "Base Course", type: "number", defaultValue: 66, min: 0, max: 360, step: 1, unit: "deg", group: "Navigation" };
const BATTERY_PARAM: SimulationParameterDefinition = { id: "batteryV", label: "Battery Voltage", type: "number", defaultValue: 12.8, min: 10, max: 16, step: 0.1, unit: "V", group: "Electrical" };
const CURRENT_SET_PARAM: SimulationParameterDefinition = { id: "currentSetDeg", label: "Current Set", type: "number", defaultValue: 90, min: 0, max: 360, step: 1, unit: "deg", group: "Tide / Current" };
const CURRENT_DRIFT_PARAM: SimulationParameterDefinition = { id: "currentDriftKt", label: "Current Drift", type: "number", defaultValue: 0.8, min: 0, max: 5, step: 0.1, unit: "kt", group: "Tide / Current" };
const ENGINE_RPM_PARAM: SimulationParameterDefinition = { id: "engineRpm", label: "Engine RPM", type: "number", defaultValue: 2200, min: 600, max: 3000, step: 100, unit: "rpm", group: "Engine" };
const DEPTH_PARAM: SimulationParameterDefinition = { id: "depthM", label: "Depth", type: "number", defaultValue: 18, min: 2, max: 80, step: 1, unit: "m", group: "Navigation" };

const EXPECTATIONS: Record<string, SimulationScenarioExpectation> = {
  "env-speed": {
    objective: "heading",
    summary: "Boat speed and course, calm ambient wind.",
    expectedMapBehavior: "The vessel starts at the live GPS/AIS position and moves on the selected course at the configured speed.",
    expectedAutopilotBehavior: "Not simulated here — engage the real autopilot manually from the Autopilot page to steer against this environment.",
  },
  "env-wind": {
    objective: "wind",
    summary: "True/apparent wind, tunable gusts.",
    expectedMapBehavior: "The vessel moves while true and apparent wind (and gusts) evolve with boat speed and heading.",
    expectedAutopilotBehavior: "Not simulated here — engage the real autopilot manually (e.g. WIND mode) to see how it reacts to this wind.",
  },
  "env-current": {
    objective: "heading",
    summary: "Lateral current/tide set and drift.",
    expectedMapBehavior: "COG drifts away from heading as the current sets across the track.",
    expectedAutopilotBehavior: "Not simulated here — engage the real autopilot manually and watch it correct (or not) for this current.",
  },
  "env-wind-shift": {
    objective: "wind",
    summary: "True wind direction swings while gusting.",
    expectedMapBehavior: "The vessel keeps moving while the true wind backs and veers by tens of degrees.",
    expectedAutopilotBehavior: "Not simulated here — engage the real autopilot in WIND mode and watch it follow the shift.",
  },
  // full-sensor has no expectation on purpose: an objective plus its autopilot channels would make
  // the generator script an engaged autopilot (see SignalGenerator.kind).
  "motor-cruise": {
    objective: "heading",
    summary: "Motoring with engine, fuel, charging and depth telemetry.",
    expectedMapBehavior: "The vessel motors on the selected course; engine, fuel and battery gauges move.",
    expectedAutopilotBehavior: "No autopilot.",
  },
  "low-battery": {
    objective: "safety",
    summary: "House battery sags into the low and critical alarm bands.",
    expectedMapBehavior: "The vessel keeps moving; battery voltage falls below 11.5 V, then below 10.8 V.",
    expectedAutopilotBehavior: "No autopilot. The low-voltage alarms should raise in the UI.",
  },
};

// Sensor stand-ins only: rudder feedback, a target heading and the route geometry, never pilot state.
const FULL_SENSOR_AP_CHANNELS = new Set(["ap.targetHeading", "ap.targetRudderAngle", "ap.rudderAngle", "ap.driveCurrent", "ap.route.xte", "ap.route.bearing", "ap.route.distance"]);

const makePreset = (
  id: string,
  name: string,
  description: string,
  category: SimulationScenarioDocument["category"],
  channels: SimulationChannelDefinition[],
  timeline: SimulationTimelineAction[],
  tags: string[],
  params: SimulationParameterDefinition[],
  durationMs = 180_000,
  // closed-loop: also seeds the real autopilot engine's bench (via /sim/reset) so the operator can
  // engage the real autopilot against it. data: Signal K only, no autopilot needed.
  mode: SimulationScenarioDocument["mode"] = "closed-loop",
): SimulationScenarioDocument => ({
  id,
  version: "1.0.0",
  name,
  description,
  category,
  mode,
  defaultDurationMs: durationMs,
  defaultSpeed: 1,
  parameters: [SEED_PARAM, SPEED_PARAM, { ...DURATION_PARAM, defaultValue: durationMs }, ...params],
  channels,
  timeline,
  tags,
  ...(EXPECTATIONS[id] ? { expectation: EXPECTATIONS[id] } : {}),
  isPreset: true,
  createdAt: now,
  updatedAt: now,
});

// Pure environment: speed/course, wind, battery. Never engine (no real RPM/fuel sensor exists)
// and never autopilot (engagement is always the operator's real, manual action).
const environmentChannels = [...NAV_CHANNELS, ...WIND_CHANNELS, ...ELECTRICAL_CHANNELS];

export const SCENARIO_PRESETS: SimulationScenarioDocument[] = [
  makePreset(
    "env-speed",
    "Speed",
    "Boat speed and course over calm ambient wind: adjustable speed, course and battery. No engine or autopilot channels — speed is the only real, GPS/AIS-derived quantity.",
    "navigation",
    environmentChannels,
    [
      { id: "start", atSimulatedMs: 0, type: "marker", label: "Underway" },
      { id: "cruise", atSimulatedMs: 30_000, type: "marker", label: "Cruise speed established" },
    ],
    ["speed", "navigation", "environment"],
    [BOAT_SPEED_PARAM, COURSE_PARAM, WIND_SPEED_PARAM, WIND_DIR_PARAM, BATTERY_PARAM],
  ),
  makePreset(
    "env-wind",
    "Wind",
    "True/apparent wind with tunable speed, direction and gusts, over a moving vessel: use for wind-mode manual testing. No engine or autopilot channels.",
    "wind",
    environmentChannels,
    [
      { id: "start", atSimulatedMs: 0, type: "marker", label: "Wind established" },
      { id: "gust", atSimulatedMs: 42_000, type: "marker", label: "Gust window" },
    ],
    ["wind", "environment"],
    [WIND_SPEED_PARAM, WIND_DIR_PARAM, GUST_PROB_PARAM, GUST_DELTA_PARAM, BOAT_SPEED_PARAM, COURSE_PARAM, BATTERY_PARAM],
  ),
  makePreset(
    "env-current",
    "Tide and current",
    "Lateral current/tide set and drift over a moving vessel: COG diverges from heading. No engine or autopilot channels.",
    "navigation",
    environmentChannels,
    [
      { id: "start", atSimulatedMs: 0, type: "marker", label: "Underway" },
      { id: "set", atSimulatedMs: 20_000, type: "marker", label: "Current set building" },
    ],
    ["current", "tide", "navigation", "environment"],
    [CURRENT_SET_PARAM, CURRENT_DRIFT_PARAM, BOAT_SPEED_PARAM, COURSE_PARAM, WIND_SPEED_PARAM, WIND_DIR_PARAM, BATTERY_PARAM],
  ),
  makePreset(
    "env-wind-shift",
    "Wind shift",
    "True wind backs and veers by tens of degrees while gusting, over a moving vessel: use to test WIND mode following a shift. No engine or autopilot channels.",
    "wind",
    environmentChannels,
    [
      { id: "start", atSimulatedMs: 0, type: "marker", label: "Wind established" },
      { id: "shift", atSimulatedMs: 17_000, type: "marker", label: "Shift building" },
    ],
    ["wind", "shift", "environment"],
    [WIND_SPEED_PARAM, WIND_DIR_PARAM, GUST_PROB_PARAM, GUST_DELTA_PARAM, BOAT_SPEED_PARAM, COURSE_PARAM, BATTERY_PARAM],
  ),
  makePreset(
    "full-sensor",
    "All sensors",
    "Publishes every Signal K path the UI instrument catalogue uses (navigation, wind, depth, environment, electrical, engine, performance, rudder and autopilot target) so every Instruments tile shows a live value. Data only: no autopilot engine needed; the autopilot target and rudder are sensor stand-ins, never an engaged pilot.",
    "sensors",
    [
      ...NAV_CHANNELS,
      ...WIND_CHANNELS,
      DEPTH_CHANNEL, // before NAV_EXTRA: keel/surface depth derive from it within the same tick
      ...NAV_EXTRA_CHANNELS,
      ...ENV_CHANNELS,
      ...ELECTRICAL_CHANNELS,
      ...CHARGING_CHANNELS,
      ...ENGINE_CHANNELS,
      ...ENGINE_EXTRA_CHANNELS,
      ...TANK_CHANNELS,
      ...PERFORMANCE_CHANNELS,
      ...AUTOPILOT_CHANNELS.filter((channel) => FULL_SENSOR_AP_CHANNELS.has(channel.id)),
    ],
    [{ id: "start", atSimulatedMs: 0, type: "marker", label: "All sensors publishing" }],
    ["sensors", "acceptance", "data"],
    [BOAT_SPEED_PARAM, COURSE_PARAM, WIND_SPEED_PARAM, WIND_DIR_PARAM, DEPTH_PARAM, BATTERY_PARAM, ENGINE_RPM_PARAM],
    600_000,
    "data",
  ),
  makePreset(
    "motor-cruise",
    "Motor cruise",
    "Motoring on a set course: engine RPM, coolant, oil pressure, fuel level and rate, alternator and battery, and depth. Data only: no autopilot engine needed.",
    "motor",
    [...NAV_CHANNELS, DEPTH_CHANNEL, ...ELECTRICAL_CHANNELS, ...ENGINE_CHANNELS, ...ENGINE_EXTRA_CHANNELS, ...TANK_CHANNELS, ...CHARGING_CHANNELS.filter((channel) => channel.id === "elec.alternatorCurrent")],
    [
      { id: "start", atSimulatedMs: 0, type: "marker", label: "Engine running" },
      { id: "cruise", atSimulatedMs: 30_000, type: "marker", label: "Cruise speed established" },
    ],
    ["motor", "engine", "tanks", "data"],
    [BOAT_SPEED_PARAM, COURSE_PARAM, ENGINE_RPM_PARAM, DEPTH_PARAM, BATTERY_PARAM],
    300_000,
    "data",
  ),
  makePreset(
    "low-battery",
    "Low battery",
    "House battery sags from 12.6 V through the low (11.5 V) and critical (10.8 V) alarm bands over two minutes. Data only: no autopilot engine needed.",
    "electricity",
    [...NAV_CHANNELS, ...ELECTRICAL_CHANNELS],
    [
      { id: "start", atSimulatedMs: 0, type: "marker", label: "Battery healthy" },
      { id: "sag", atSimulatedMs: 20_000, type: "ramp", channelId: "elec.voltage", value: 11.2, durationMs: 50_000, label: "Battery sagging" },
      { id: "critical", atSimulatedMs: 80_000, type: "ramp", channelId: "elec.voltage", value: 10.3, durationMs: 40_000, label: "Critical voltage" },
    ],
    ["electrical", "alarms", "safety", "data"],
    [BOAT_SPEED_PARAM, COURSE_PARAM, { ...BATTERY_PARAM, defaultValue: 12.6 }],
    180_000,
    "data",
  ),
];

const scenarioMap = new Map(SCENARIO_PRESETS.map((scenario) => [scenario.id, scenario]));

export const listPresetScenarios = (): SimulationScenarioDocument[] => SCENARIO_PRESETS.map((scenario) => structuredClone(scenario));
export const getPresetScenario = (id: string): SimulationScenarioDocument | null => {
  const scenario = scenarioMap.get(id);
  return scenario ? structuredClone(scenario) : null;
};
