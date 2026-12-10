// Signal K Resource Types
// Based on Signal K Specification for Resources

export interface SKPosition {
  latitude: number;
  longitude: number;
  altitude?: number;
}

export interface SKResourceBase {
  name?: string;
  description?: string;
  timestamp?: string;
  source?: string;
  group?: string;
}

export interface SKWaypoint extends SKResourceBase {
  type?: string;
  position?: SKPosition;
  feature?: any; // GeoJSON Point
}

export interface SKRoute extends SKResourceBase {
  /** Metres. */
  distance?: number;
  start?: string;
  end?: string;
  feature?: any; // GeoJSON LineString
}

export interface SKTrack extends SKResourceBase {
  feature?: any; // GeoJSON LineString or MultiLineString
}

export type ResourceType = 'waypoints' | 'routes' | 'notes' | 'regions' | 'tracks';

export interface ResourceMap<T> {
  [id: string]: T;
}

/** A point of a saved route; `waypointId` links it to the waypoint it was made from. */
export interface RoutePoint {
  lat: number;
  lon: number;
  name?: string;
  waypointId?: string;
}

/** `type` of the waypoints the app makes to draw a route; it removes them with that route. */
export const GENERATED_WAYPOINT_TYPE = 'route-point';

const isLonLat = (value: unknown): value is [number, number] =>
  Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1]);

/** The GeoJSON feature is what Signal K stores; `position` is only a convenience on this side. */
export function waypointPosition(waypoint: SKWaypoint): SKPosition | null {
  const coordinates: unknown = waypoint.feature?.geometry?.type === 'Point' ? waypoint.feature.geometry.coordinates : null;
  if (isLonLat(coordinates)) return { latitude: coordinates[1], longitude: coordinates[0] };
  const position = waypoint.position;
  return position && Number.isFinite(position.latitude) && Number.isFinite(position.longitude) ? position : null;
}

export function routePoints(route: SKRoute): RoutePoint[] {
  const geometry = route.feature?.geometry as { type?: string; coordinates?: unknown } | undefined;
  if (geometry?.type !== 'LineString' || !Array.isArray(geometry.coordinates)) return [];
  const meta: unknown = route.feature.properties?.coordinatesMeta;
  const names = route.feature.properties?.waypointNames as Record<string, unknown> | null | undefined;
  return geometry.coordinates.flatMap((coordinate, index) => {
    if (!isLonLat(coordinate)) return [];
    const entry = (Array.isArray(meta) ? meta[index] : null) as { href?: unknown; name?: unknown } | null | undefined;
    const waypointId = typeof entry?.href === 'string' ? entry.href.split('/').pop() : undefined;
    const name = entry?.name || (waypointId && names?.[waypointId]);
    return [{
      lat: coordinate[1],
      lon: coordinate[0],
      ...(typeof name === 'string' && name ? { name } : {}),
      ...(waypointId ? { waypointId } : {}),
    }];
  });
}

export function routeFeature(points: RoutePoint[]): unknown {
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: points.map((point) => [point.lon, point.lat]) },
    properties: {
      coordinatesMeta: points.map((point) =>
        point.waypointId ? { href: `/resources/waypoints/${point.waypointId}` } : { name: point.name ?? '' }),
      // Signal K refuses a point with both a link and a name; this keeps the name if the waypoint is deleted.
      waypointNames: Object.fromEntries(points.flatMap((point) =>
        point.waypointId && point.name ? [[point.waypointId, point.name]] : [])),
    },
  };
}
