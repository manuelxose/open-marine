import type { ChartSettings } from '../../../state/chart/chart-settings.service';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import {
  AisNavStatus,
  getAisTargetKind,
  type AisTarget,
  type AisTrackPoint,
} from '../../../core/models/ais.model';
import { type PositionValue } from '../../../state/datapoints/datapoint.selectors';
import type { DataPoint } from '../../../core/models/datapoint.models';
import {
  getAisTargetIconId,
  mapAisTargetToVesselTypeFilter,
} from '../../../core/models/chart-vessel-types';
import { projectDestination, toDegrees } from '../../../core/calculations/navigation';
import type { CpaLinesFeatureCollection } from '../types/chart-geojson';
import {
  positiveOr,
  isTargetExpired,
  getTargetAgeMs,
  resolveNavStatus,
} from './chart-facade-helpers';

const AIS_TRACK_MAX_AGE_MS = 30 * 60 * 1000;
const AIS_PREDICTION_SECONDS = 6 * 60;

export function isTargetHiddenByStatus(
  target: AisTarget,
  hideMoored: boolean,
  hideAnchored: boolean,
): boolean {
  if (!hideMoored && !hideAnchored) {
    return false;
  }

  const state = resolveNavStatus(target.state);
  if (state === null) {
    return false;
  }

  if (hideMoored && state === AisNavStatus.Moored) {
    return true;
  }
  if (hideAnchored && state === AisNavStatus.AtAnchor) {
    return true;
  }
  return false;
}

export function isTargetInactive(
  target: AisTarget,
  inactiveAfterMinutes: number,
  nowMs: number,
): boolean {
  const inactiveMs = positiveOr(inactiveAfterMinutes, 6) * 60_000;
  return getTargetAgeMs(target, nowMs) >= inactiveMs;
}

export function buildAisTargetsGeoJson(
  targetsMap: ReadonlyMap<string, AisTarget>,
  settings: ChartSettings,
): FeatureCollection<Point> {
  const now = Date.now();
  const visibleTypes = new Set(settings.visibleVesselTypes);
  const features: Feature<Point>[] = [];
  for (const t of targetsMap.values()) {
    if (isTargetExpired(t, settings.aisRemoveAfterMinutes, now)) {
      continue;
    }
    if (isTargetHiddenByStatus(t, settings.hideMooredTargets, settings.hideAnchoredTargets)) {
      continue;
    }
    if (!Number.isFinite(t.latitude) || !Number.isFinite(t.longitude)) {
      continue;
    }

    const vesselTypeKey = mapAisTargetToVesselTypeFilter(t.vesselType, t.state);
    if (!visibleTypes.has(vesselTypeKey)) {
      continue;
    }

    const dangerous = t.isDangerous === true && t.riskEligible === true;
    const inactive = isTargetInactive(t, settings.aisInactiveAfterMinutes, now);
    const targetKind = getAisTargetKind(t);

    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [t.longitude, t.latitude],
      },
      properties: {
        mmsi: t.mmsi,
        heading: toDegrees(t.heading ?? t.cog ?? 0),
        status: dangerous ? 'dangerous' : 'normal',
        vesselTypeKey,
        targetKind,
        iconId: getAisTargetIconId(targetKind, vesselTypeKey, dangerous),
        name: t.name ?? t.mmsi,
        inactive,
      },
    });
  }
  return {
    type: 'FeatureCollection',
    features,
  } as FeatureCollection<Point>;
}

export function buildCpaLinesGeoJson(
  targets: AisTarget[],
  ownPos: DataPoint<PositionValue> | undefined,
  settings: ChartSettings,
): CpaLinesFeatureCollection {
  const features: Feature<LineString>[] = [];
  if (!ownPos?.value || !ownPos.timestamp) {
    return { type: 'FeatureCollection', features: [] } as CpaLinesFeatureCollection;
  }

  const ownLat = ownPos.value.latitude;
  const ownLon = ownPos.value.longitude;
  if (!Number.isFinite(ownLat) || !Number.isFinite(ownLon)) {
    return { type: 'FeatureCollection', features: [] } as CpaLinesFeatureCollection;
  }

  const now = Date.now();
  const visibleTypes = new Set(settings.visibleVesselTypes);

  // Draw only own-ship -> target hazard links to avoid any target-target interpretation.
  for (const t of targets) {
    if (t.riskEligible !== true || t.isDangerous !== true) {
      continue;
    }
    if (isTargetExpired(t, settings.aisRemoveAfterMinutes, now)) {
      continue;
    }
    if (isTargetHiddenByStatus(t, settings.hideMooredTargets, settings.hideAnchoredTargets)) {
      continue;
    }

    const vesselTypeKey = mapAisTargetToVesselTypeFilter(t.vesselType, t.state);
    if (!visibleTypes.has(vesselTypeKey)) {
      continue;
    }
    if (!Number.isFinite(t.latitude) || !Number.isFinite(t.longitude)) {
      continue;
    }
    if (typeof t.tcpa !== 'number' || !Number.isFinite(t.tcpa)) {
      continue;
    }
    if (t.tcpa < 0 || t.tcpa > 120 * 60) {
      continue;
    }

    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [ownLon, ownLat],
          [t.longitude, t.latitude],
        ],
      },
      properties: {},
    });
  }
  return { type: 'FeatureCollection', features } as CpaLinesFeatureCollection;
}

export function buildAisTracksGeoJson(
  targetsMap: ReadonlyMap<string, AisTarget>,
  settings: ChartSettings,
  getTrackPoints: (mmsi: string) => AisTrackPoint[],
): FeatureCollection<LineString> {
  if (!settings.showAisTracks) {
    return { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>;
  }

  const now = Date.now();
  const visibleTypes = new Set(settings.visibleVesselTypes);
  const features: Feature<LineString>[] = [];

  for (const [mmsi, target] of targetsMap) {
    if (isTargetExpired(target, settings.aisRemoveAfterMinutes, now)) {
      continue;
    }
    if (isTargetHiddenByStatus(target, settings.hideMooredTargets, settings.hideAnchoredTargets)) {
      continue;
    }

    const vesselTypeKey = mapAisTargetToVesselTypeFilter(target.vesselType, target.state);
    if (!visibleTypes.has(vesselTypeKey)) {
      continue;
    }

    const points: AisTrackPoint[] = getTrackPoints(mmsi);
    if (points.length < 2) {
      continue;
    }

    const validPoints = points.filter(
      (point) => Number.isFinite(point.longitude) && Number.isFinite(point.latitude),
    );
    if (validPoints.length < 2) {
      continue;
    }
    const dangerous = target.isDangerous === true && target.riskEligible === true;
    for (let index = 1; index < validPoints.length; index++) {
      const previous = validPoints[index - 1]!;
      const current = validPoints[index]!;
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [previous.longitude, previous.latitude],
            [current.longitude, current.latitude],
          ],
        },
        properties: {
          mmsi,
          segment: index,
          isDangerous: dangerous,
          age: Math.min(1, Math.max(0, (now - current.timestamp) / AIS_TRACK_MAX_AGE_MS)),
        },
      });
    }
  }

  return { type: 'FeatureCollection', features } as FeatureCollection<LineString>;
}

export function buildAisPredictionsGeoJson(
  targetsMap: ReadonlyMap<string, AisTarget>,
  settings: ChartSettings,
): FeatureCollection<LineString> {
  if (!settings.showAisTracks) {
    return { type: 'FeatureCollection', features: [] } as FeatureCollection<LineString>;
  }

  const now = Date.now();
  const visibleTypes = new Set(settings.visibleVesselTypes);
  const features: Feature<LineString>[] = [];

  for (const [mmsi, target] of targetsMap) {
    if (isTargetExpired(target, settings.aisRemoveAfterMinutes, now)) {
      continue;
    }
    if (isTargetHiddenByStatus(target, settings.hideMooredTargets, settings.hideAnchoredTargets)) {
      continue;
    }

    const vesselTypeKey = mapAisTargetToVesselTypeFilter(target.vesselType, target.state);
    if (!visibleTypes.has(vesselTypeKey)) {
      continue;
    }

    if (!Number.isFinite(target.latitude) || !Number.isFinite(target.longitude)) {
      continue;
    }
    if (typeof target.sog !== 'number' || !Number.isFinite(target.sog) || target.sog < 0.5) {
      continue;
    }
    if (typeof target.cog !== 'number' || !Number.isFinite(target.cog)) {
      continue;
    }

    const distanceMeters = target.sog * AIS_PREDICTION_SECONDS;
    const future = projectDestination(
      { lat: target.latitude, lon: target.longitude },
      toDegrees(target.cog),
      distanceMeters,
    );
    const dangerous = target.isDangerous === true && target.riskEligible === true;

    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [target.longitude, target.latitude],
          [future.lon, future.lat],
        ],
      },
      properties: {
        mmsi,
        isDangerous: dangerous,
      },
    });
  }

  return { type: 'FeatureCollection', features } as FeatureCollection<LineString>;
}
