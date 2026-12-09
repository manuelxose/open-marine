import type { FeatureCollection, LineString, Point } from 'geojson';

export interface WaypointFeatureProperties {
  id: string;
  name: string;
  active: boolean;
}

export type WaypointFeatureCollection = FeatureCollection<Point, WaypointFeatureProperties>;

/** Route legs (`index`, `unsafe` from the ENC check) and one drag handle per leg midpoint (`afterId`). */
export type RouteFeatureCollection = FeatureCollection<
  LineString | Point,
  { index?: number; unsafe?: boolean; afterId?: string }
>;

export type CpaLinesFeatureCollection = FeatureCollection<LineString>;
