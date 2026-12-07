/**
 * Maps catalog instrument IDs to visual widget component types.
 * Instruments NOT in this map get numeric-only rendering.
 *
 * Shared by the Instruments page and the Dashboard instrument tiles so both
 * resolve the same visual representation from a single source of truth.
 */
export type VisualWidgetType =
  | 'compass'
  | 'speedometer'
  | 'depth'
  | 'wind'
  | 'rudder'
  | 'engine-rpm'
  | 'tank'
  | 'battery'
  | 'cog'
  | 'autopilot-compass';

// Each visual widget is hard-wired to its own Signal K paths, so it is mapped
// only to the one instrument whose value it actually draws. Mapping it to more
// instruments repeats the same gauge (and shows the wrong data, e.g. a true
// heading dial on "Heading Magnetic" or the online forecast on sensor temps).
export const VISUAL_WIDGET_MAP: Record<string, VisualWidgetType> = {
  hdg_true: 'compass',
  cog: 'cog',
  sog: 'speedometer',
  depth_transducer: 'depth',
  awa: 'wind',
  rpm: 'engine-rpm',
  fuel_level: 'tank',
  battery_soc: 'battery',
  rudder: 'rudder',
  ap_heading: 'autopilot-compass',
};

/** Whether an instrument has a dedicated visual widget. */
export function hasVisualWidget(instrumentId: string): boolean {
  return instrumentId in VISUAL_WIDGET_MAP;
}

/** Resolve the visual widget type for an instrument, or null for numeric-only. */
export function getVisualWidgetType(instrumentId: string): VisualWidgetType | null {
  return VISUAL_WIDGET_MAP[instrumentId] ?? null;
}
