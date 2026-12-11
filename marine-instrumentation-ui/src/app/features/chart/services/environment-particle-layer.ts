import * as maplibregl from 'maplibre-gl';
import {
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from 'maplibre-gl';
import { fetchMarineResource } from '../../../data-access/chart/marine-field-cache';

/** Layers whose colour is a value of their own and whose particles ride another layer's flow. */
export type ScalarKind = 'seaTemperature' | 'airTemperature' | 'precipitation' | 'clouds' | 'pressure';
export type ParticleKind = 'wind' | 'currents' | 'waves' | ScalarKind;
type FlowKind = 'wind' | 'currents' | 'waves';

/** The field that moves a layer's particles: sea temperature drifts with the current, the air layers with the wind. */
export const flowOf = (kind: ParticleKind): FlowKind =>
  kind === 'wind' || kind === 'currents' || kind === 'waves' ? kind : kind === 'seaTemperature' ? 'currents' : 'wind';
type Position = [longitude: number, latitude: number];

interface MarineFieldResponse {
  field?: {
    dataGrid?: {
      kind?: 'points' | 'regular';
      nodeCount?: number;
      longitude?: number[];
      latitude?: number[];
      width?: number;
      height?: number;
      origin?: Position;
      spacing?: Position;
      components?: Record<string, Array<number | null>>;
    };
    metadata?: { boundingBox?: [number, number, number, number] };
  };
}

interface FeatureCollection {
  features?: Array<{
    geometry?: {
      type?: 'Point' | 'Polygon' | 'MultiPolygon';
      coordinates?: number[] | number[][][] | number[][][][];
    };
    properties?: { value?: unknown };
  }>;
}

interface VectorSample {
  longitude: number;
  latitude: number;
  u: number;
  v: number;
}

interface Particle {
  longitude: number;
  latitude: number;
  /** Seconds alive. */
  age: number;
  /** Seconds since the last trail point was fixed. */
  sinceTrail: number;
  /** Field magnitude where the particle is: m/s, or metres of significant height for waves. */
  magnitude: number;
  /** 0..1 strength of its trail: how much it rains or how cloudy it is where it started; 1 elsewhere. */
  weight: number;
  /** Mercator coordinates, oldest first; the last one follows the particle. */
  trail: Position[];
}

interface ParticleField {
  samples: VectorSample[];
  bounds: [number, number, number, number];
  regularGrid?: {
    width: number;
    height: number;
    origin: Position;
    spacing: Position;
    u: Array<number | null>;
    v: Array<number | null>;
  };
}

interface MarineMaskGrid {
  bounds: [number, number, number, number];
  width: number;
  height: number;
  cells: Uint8Array;
}

const VERTEX_SHADER = `
  precision highp float;
  uniform mat4 u_matrix;
  uniform vec4 u_origin;
  uniform vec2 u_offset;
  attribute vec2 a_position;
  attribute float a_alpha;
  varying float v_alpha;
  void main() {
    gl_Position = u_origin + u_matrix * vec4(a_position, 0.0, 0.0);
    gl_Position.xy += u_offset * gl_Position.w;
    v_alpha = a_alpha;
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  uniform vec4 u_color;
  varying float v_alpha;
  void main() {
    float alpha = u_color.a * v_alpha;
    gl_FragColor = vec4(u_color.rgb * alpha, alpha);
  }
`;

export const particleTargetFor = (
  layer: ParticleKind,
  area: number,
  memoryGb: number,
): number => particleTargetForFlow(flowOf(layer), area, memoryGb);

const particleTargetForFlow = (kind: FlowKind, area: number, memoryGb: number): number => kind === 'waves'
  // Crests are wide marks: a sparse set reads as a sea surface, a dense one as noise.
  ? Math.max(90, Math.min(600, Math.round(area / 2600 * (memoryGb <= 2 ? 0.5 : 1))))
  : kind === 'currents'
  ? Math.max(
      360,
      Math.min(
        2400,
        Math.round(area / 780 * (memoryGb <= 2 ? 0.42 : memoryGb <= 4 ? 0.72 : 1) * 1.12),
      ),
    )
  : Math.max(
      180,
      Math.min(
        1300,
        Math.round(area / 1600 * (memoryGb <= 2 ? 0.35 : memoryGb <= 4 ? 0.65 : 1)),
      ),
    );

/**
 * Screen speed of a particle, in pixels per second. Particles move in screen space so the flow reads
 * at every zoom (moved in metres, a 0.1 m/s current covers a hundredth of a pixel per second at harbour
 * scale). The square root keeps a weak flow visible next to a strong one; the order is preserved.
 */
export const particlePixelSpeed = (layer: ParticleKind, metersPerSecond: number): number => {
  const kind = flowOf(layer);
  return kind === 'waves' ? WAVE_PIXEL_SPEED : (kind === 'wind' ? 14 : 60) * Math.sqrt(Math.max(0, metersPerSecond));
};

/** Eastward/northward vector of a wave field node: points where the waves go, as long as they are high. */
export const waveVector = (heightMeters: number, directionFromDeg: number): { u: number; v: number } => {
  const towards = (directionFromDeg + 180) * Math.PI / 180;
  return { u: heightMeters * Math.sin(towards), v: heightMeters * Math.cos(towards) };
};

type Rgb = readonly [number, number, number];
type ColorStop = readonly [value: number, r: number, g: number, b: number, a: number];
// The Glass Bridge cool → warm ramp (--gb-data-*): WebGL and canvas cannot read the CSS tokens.
const COLD: Rgb = [30, 58, 138];
const DEEP: Rgb = [14, 116, 144];
const COOL: Rgb = [56, 189, 248];
const MID: Rgb = [250, 204, 21];
const WARM: Rgb = [249, 115, 22];
const HOT: Rgb = [239, 68, 68];
const stop = (value: number, [r, g, b]: Rgb, alpha = 255): ColorStop => [value, r, g, b, alpha];

/** Value → colour of each layer's tint. Wind and current speeds are in knots. */
const SHADE_RAMPS: Record<ParticleKind, readonly ColorStop[]> = {
  // Calm water stays blue; only a rough sea turns warm.
  waves: [stop(0, DEEP), stop(1, COOL), stop(2.5, MID), stop(4, WARM), stop(6, HOT)],
  // Beaufort 3 / 4 / 6 / 8 at the stops.
  wind: [stop(0, DEEP), stop(8, COOL), stop(16, MID), stop(25, WARM), stop(34, HOT)],
  currents: [stop(0, DEEP), stop(0.5, COOL), stop(1, MID), stop(2, HOT)],
  seaTemperature: [stop(10, COLD), stop(14, DEEP), stop(18, COOL), stop(21, MID), stop(24, HOT)],
  airTemperature: [stop(-5, COLD), stop(5, DEEP), stop(14, COOL), stop(22, MID), stop(30, WARM), stop(38, HOT)],
  // Dry and clear areas stay transparent, so rain and cloud stand out instead of tinting the whole chart.
  precipitation: [stop(0, COOL, 0), stop(0.2, COOL), stop(2, [37, 99, 235]), stop(6, MID), stop(15, HOT)],
  clouds: [stop(0, [226, 232, 240], 0), stop(40, [203, 213, 225]), stop(100, [100, 116, 139])],
  // Lows deepen to violet, highs fade to pale: a warm tint would read as a warning on a calm high.
  pressure: [stop(980, [124, 58, 237]), stop(1000, DEEP), stop(1013, COOL), stop(1030, [186, 230, 253]), stop(1045, [240, 249, 255])],
};

/** RGBA (0..255) of a layer's tint for a value, interpolated between its stops and held at the ends. */
export const shadeColor = (kind: ParticleKind, value: number): [number, number, number, number] => {
  const stops = SHADE_RAMPS[kind];
  const upper = stops.findIndex(([at]) => value < at);
  const held = upper === 0 ? stops[0]! : upper < 0 ? stops[stops.length - 1]! : null;
  if (held) return [held[1], held[2], held[3], held[4]];
  const low = stops[upper - 1]!;
  const high = stops[upper]!;
  const t = (value - low[0]) / (high[0] - low[0]);
  const mix = (index: 1 | 2 | 3 | 4) => Math.round(low[index] + (high[index] - low[index]) * t);
  return [mix(1), mix(2), mix(3), mix(4)];
};

/** How strongly a scalar layer's trail is drawn: no streaks without rain, no drift under a clear sky. */
const TRAIL_WEIGHT: Partial<Record<ParticleKind, (value: number) => number>> = {
  precipitation: (millimetres) => Math.min(1, Math.max(0, millimetres)),
  clouds: (percent) => Math.min(1, Math.max(0, percent / 100)),
};

const KNOTS_PER_MPS = 1.943844;

/** A georeferenced picture for a MapLibre image source. */
export interface FieldShade {
  url: string;
  coordinates: [[number, number], [number, number], [number, number], [number, number]];
}

const WAVE_PIXEL_SPEED = 12;
const WAVE_LIFE_SECONDS = 3.4;
const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
const TRAIL_STEP_SECONDS = 0.06;
const SHADOW_OFFSETS_PX: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const mercator = (longitude: number, latitude: number): Position => {
  const coordinate = maplibregl.MercatorCoordinate.fromLngLat([longitude, latitude]);
  return [coordinate.x, coordinate.y];
};

/**
 * CPU-advection/WebGL-render custom layer.
 *
 * The physical field remains the provider grid. IDW is only the mathematical
 * interpolation used to move a dense visual particle representation.
 */
export class EnvironmentParticleLayer implements CustomLayerInterface {
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  private map: MapLibreMap | null = null;
  private program: WebGLProgram | null = null;
  private positionBuffer: WebGLBuffer | null = null;
  private alphaBuffer: WebGLBuffer | null = null;
  private matrixLocation: WebGLUniformLocation | null = null;
  private colorLocation: WebGLUniformLocation | null = null;
  private offsetLocation: WebGLUniformLocation | null = null;
  private originLocation: WebGLUniformLocation | null = null;
  private positionLocation = -1;
  private alphaLocation = -1;
  private field: ParticleField | null = null;
  private marinePolygons: number[][][][] = [];
  private marineMaskGrid: MarineMaskGrid | null = null;
  private particles: Particle[] = [];
  /** Scalar layers: their values, as IDW samples with the value in `u`. */
  private scalarSamples: VectorSample[] | null = null;
  private trails = true;
  private loadAbort: AbortController | null = null;
  private previousFrame = 0;
  private lastParticleTarget = 0;
  private metricsStartedAt = 0;
  private renderedFrames = 0;
  private renderCostTotalMs = 0;

  constructor(
    readonly id: string,
    private readonly kind: ParticleKind,
    private fieldUrl: string,
    private maskUrl: string,
    private opacity = 0.82,
    private zonePolygon: number[][][] | null = null,
    /** Receives the layer's tint each time its field loads, or null when it fails. */
    private readonly onShade?: (shade: FieldShade | null) => void,
    /** Scalar layers: GeoJSON of `value` points or cells; the tint shows it, the flow field moves the trails. */
    private scalarUrl: string | null = null,
  ) {}

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.positionBuffer = gl.createBuffer();
    this.alphaBuffer = gl.createBuffer();
    this.matrixLocation = gl.getUniformLocation(this.program, 'u_matrix');
    this.colorLocation = gl.getUniformLocation(this.program, 'u_color');
    this.offsetLocation = gl.getUniformLocation(this.program, 'u_offset');
    this.originLocation = gl.getUniformLocation(this.program, 'u_origin');
    this.positionLocation = gl.getAttribLocation(this.program, 'a_position');
    this.alphaLocation = gl.getAttribLocation(this.program, 'a_alpha');
    void this.load();
  }

  onRemove(_map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.loadAbort?.abort();
    if (this.positionBuffer) gl.deleteBuffer(this.positionBuffer);
    if (this.alphaBuffer) gl.deleteBuffer(this.alphaBuffer);
    if (this.program) gl.deleteProgram(this.program);
    this.map = null;
    this.program = null;
    this.positionBuffer = null;
    this.alphaBuffer = null;
    this.particles = [];
  }

  setUrls(fieldUrl: string, maskUrl: string, zonePolygon: number[][][] | null, scalarUrl: string | null = null): void {
    if (fieldUrl === this.fieldUrl
      && maskUrl === this.maskUrl
      && scalarUrl === this.scalarUrl
      && JSON.stringify(zonePolygon) === JSON.stringify(this.zonePolygon)) return;
    this.fieldUrl = fieldUrl;
    this.maskUrl = maskUrl;
    this.zonePolygon = zonePolygon;
    this.scalarUrl = scalarUrl;
    void this.load();
  }

  /** Off when another layer already animates the same flow: one set of trails, not two on top. */
  setTrails(trails: boolean): void {
    if (trails === this.trails) return;
    this.trails = trails;
    this.particles = [];
    this.map?.triggerRepaint();
  }

  setOpacity(opacity: number): void {
    this.opacity = Math.max(0, Math.min(1, opacity));
  }

  getMetrics(): {
    fps: number;
    averageFrameMs: number;
    cpuFrameMs: number;
    particles: number;
    sourceNodes: number;
  } {
    const elapsed = this.metricsStartedAt === 0 ? 0 : performance.now() - this.metricsStartedAt;
    const fps = elapsed > 0 ? this.renderedFrames * 1000 / elapsed : 0;
    return {
      fps: Number(fps.toFixed(1)),
      averageFrameMs: Number((fps > 0 ? 1000 / fps : 0).toFixed(2)),
      cpuFrameMs: Number((this.renderedFrames > 0 ? this.renderCostTotalMs / this.renderedFrames : 0).toFixed(2)),
      particles: this.particles.length,
      sourceNodes: this.field?.samples.length ?? 0,
    };
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    if (!this.map || !this.program || !this.positionBuffer || !this.alphaBuffer || !this.field || !this.trails) return;
    const renderStartedAt = performance.now();
    const now = performance.now();
    if (this.metricsStartedAt === 0) this.metricsStartedAt = now;
    this.renderedFrames++;
    const elapsedSeconds = this.previousFrame === 0 ? 1 / 60 : Math.min(0.05, (now - this.previousFrame) / 1000);
    this.previousFrame = now;
    this.ensureParticleCount();
    this.advect(elapsedSeconds);
    const mapCenter = this.map.getCenter();
    const center = mercator(mapCenter.lng, mapCenter.lat);
    const { positions, alpha } = this.kind === 'waves' ? this.crestVertices(center, 'crest') : this.vertices(center);
    if (positions.length === 0) return;

    // mainMatrix is the one that takes Mercator [0..1] coordinates; modelViewProjectionMatrix expects
    // world units and sends every trail off screen.
    const matrix = options.defaultProjectionData.mainMatrix;
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.matrixLocation, false, matrix);
    // Vertices travel relative to the map centre, projected here in double precision: as absolute
    // float32 Mercator they jitter by several pixels at harbour zooms.
    gl.uniform4f(
      this.originLocation,
      matrix[0]! * center[0] + matrix[4]! * center[1] + matrix[12]!,
      matrix[1]! * center[0] + matrix[5]! * center[1] + matrix[13]!,
      matrix[2]! * center[0] + matrix[6]! * center[1] + matrix[14]!,
      matrix[3]! * center[0] + matrix[7]! * center[1] + matrix[15]!,
    );
    // WebGL literals mirror the Glass Bridge palette (wind --gb-data-info, current --gb-data-good,
    // foam --gb-text-value for waves and the scalar layers, which stay readable over any tint).
    const color = this.kind === 'wind'
      ? new Float32Array([0.22, 0.74, 0.97, this.opacity])
      : this.kind === 'currents'
        ? new Float32Array([0.18, 0.92, 0.72, this.opacity])
        : new Float32Array([0.88, 0.95, 1, this.opacity]);
    const upload = (vertexPositions: Float32Array, vertexAlpha: Float32Array) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertexPositions, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.positionLocation);
      gl.vertexAttribPointer(this.positionLocation, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.alphaBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertexAlpha, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.alphaLocation);
      gl.vertexAttribPointer(this.alphaLocation, 1, gl.FLOAT, false, 0, 0);
    };
    const shadow = new Float32Array([0.02, 0.07, 0.12, this.opacity * 0.55]); // --gb-bg-canvas
    gl.uniform2f(this.offsetLocation, 0, 0);
    if (this.kind === 'waves') {
      // The trough behind each crest, in shadow: the foam reads as a rolling wave, not a stroke.
      const trough = this.crestVertices(center, 'trough');
      upload(trough.positions, trough.alpha);
      gl.uniform4fv(this.colorLocation, shadow);
      gl.drawArrays(gl.LINES, 0, trough.positions.length / 2);
      upload(positions, alpha);
    } else {
      upload(positions, alpha);
      // A dark one-pixel halo first: the light trails alone disappear on a day chart's pale water.
      gl.uniform4fv(this.colorLocation, shadow);
      for (const [x, y] of SHADOW_OFFSETS_PX) {
        gl.uniform2f(this.offsetLocation, x * 2 / gl.drawingBufferWidth, y * 2 / gl.drawingBufferHeight);
        gl.drawArrays(gl.LINES, 0, positions.length / 2);
      }
      gl.uniform2f(this.offsetLocation, 0, 0);
    }
    gl.uniform4fv(this.colorLocation, color);
    gl.drawArrays(gl.LINES, 0, positions.length / 2);
    this.renderCostTotalMs += performance.now() - renderStartedAt;
    this.map.triggerRepaint();
  }

  private async load(): Promise<void> {
    this.loadAbort?.abort();
    const abort = new AbortController();
    this.loadAbort = abort;
    try {
      const [fieldResponse, maskResponse, scalarResponse] = await Promise.all([
        fetchMarineResource(this.fieldUrl, abort.signal),
        fetchMarineResource(this.maskUrl, abort.signal),
        this.scalarUrl ? fetchMarineResource(this.scalarUrl, abort.signal) : Promise.resolve(null),
      ]);
      if (!fieldResponse.ok) throw new Error(`Marine field returned ${fieldResponse.status}`);
      if (!maskResponse.ok) throw new Error(`Marine mask returned ${maskResponse.status}`);
      if (scalarResponse && !scalarResponse.ok) throw new Error(`Layer values returned ${scalarResponse.status}`);
      const [fieldBody, maskBody, scalarBody] = await Promise.all([
        fieldResponse.json() as Promise<MarineFieldResponse>,
        maskResponse.json() as Promise<FeatureCollection>,
        scalarResponse ? scalarResponse.json() as Promise<FeatureCollection> : Promise.resolve(null),
      ]);
      if (abort.signal.aborted) return;
      this.scalarSamples = scalarBody ? scalarValues(scalarBody) : null;
      if (this.scalarSamples?.length === 0) throw new Error('Layer has no values in the area');
      this.field = normalizeField(fieldBody);
      this.marinePolygons = normalizePolygons(maskBody);
      this.marineMaskGrid = rasterizeMarineMask(this.marinePolygons, this.field.bounds);
      this.particles = [];
      this.previousFrame = 0;
      this.metricsStartedAt = 0;
      this.renderedFrames = 0;
      this.renderCostTotalMs = 0;
      if (this.onShade) this.onShade(this.shade(this.field));
      this.map?.triggerRepaint();
    } catch (error) {
      if (!abort.signal.aborted) {
        console.warn(`[marine-particles:${this.kind}]`, error);
        this.field = null;
        this.particles = [];
        this.onShade?.(null);
      }
    }
  }

  private ensureParticleCount(): void {
    if (!this.map || !this.field) return;
    const canvas = this.map.getCanvas();
    const area = canvas.clientWidth * canvas.clientHeight;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    // Currents need a denser visual sampling than wind to reveal narrow coastal
    // channels. This does not alter or overstate the physical provider grid:
    // particles are still advected from the four nearest source nodes.
    const target = particleTargetFor(this.kind, area, memory);
    if (target === this.lastParticleTarget && this.particles.length === target) return;
    this.lastParticleTarget = target;
    while (this.particles.length < target) this.particles.push(this.spawn());
    if (this.particles.length > target) this.particles.length = target;
  }

  private advect(elapsedSeconds: number): void {
    if (!this.field || !this.map) return;
    const flow = flowOf(this.kind);
    const maxAge = flow === 'waves' ? WAVE_LIFE_SECONDS : flow === 'wind' ? 3 : 4;
    // A crest only needs its heading: the last step.
    const trailLimit = flow === 'waves' ? 2 : flow === 'wind' ? 9 : 7;
    const metersPerPixelAtEquator = EARTH_CIRCUMFERENCE_M / (512 * 2 ** this.map.getZoom());
    for (let index = 0; index < this.particles.length; index++) {
      const particle = this.particles[index]!;
      const vector = interpolateField(this.field, particle.longitude, particle.latitude);
      if (!vector || particle.age >= maxAge || !this.isMarine(particle.longitude, particle.latitude)) {
        this.particles[index] = this.spawn();
        continue;
      }
      const cosLatitude = Math.max(0.2, Math.cos(particle.latitude * Math.PI / 180));
      const speed = Math.hypot(vector.u, vector.v);
      // Metres on the ground that the particle's screen step spans at this zoom, per m/s of flow.
      const metersPerUnit = speed > 0
        ? particlePixelSpeed(this.kind, speed) * metersPerPixelAtEquator * cosLatitude * elapsedSeconds / speed
        : 0;
      const nextLongitude = particle.longitude + vector.u * metersPerUnit / (111_320 * cosLatitude);
      const nextLatitude = particle.latitude + vector.v * metersPerUnit / 111_320;
      if (!insideBounds(nextLongitude, nextLatitude, this.field.bounds) || !this.isMarine(nextLongitude, nextLatitude)) {
        this.particles[index] = this.spawn();
        continue;
      }
      particle.longitude = nextLongitude;
      particle.latitude = nextLatitude;
      particle.magnitude = speed;
      particle.age += elapsedSeconds;
      particle.sinceTrail += elapsedSeconds;
      const head = mercator(nextLongitude, nextLatitude);
      // Trail points are fixed by time, not by frame, so the trail is as long at 12 fps as at 60.
      if (particle.trail.length < 2 || particle.sinceTrail >= TRAIL_STEP_SECONDS) {
        particle.trail.push(head);
        particle.sinceTrail = 0;
        if (particle.trail.length > trailLimit) particle.trail.shift();
      } else {
        particle.trail[particle.trail.length - 1] = head;
      }
    }
  }

  private vertices(center: Position): { positions: Float32Array; alpha: Float32Array } {
    const positions: number[] = [];
    const alpha: number[] = [];
    for (const particle of this.particles) {
      if (particle.weight <= 0) continue;
      for (let index = 1; index < particle.trail.length; index++) {
        const previous = particle.trail[index - 1]!;
        const current = particle.trail[index]!;
        const opacity = particle.weight * index / particle.trail.length;
        positions.push(
          previous[0] - center[0], previous[1] - center[1],
          current[0] - center[0], current[1] - center[1],
        );
        alpha.push(opacity * 0.35, opacity);
      }
    }
    return { positions: new Float32Array(positions), alpha: new Float32Array(alpha) };
  }

  /**
   * Each wave particle as a crest: an arc across its heading, bowed forward, two pixels thick. It grows
   * with the wave height and fades in and out over its life, so the sea seems to roll in. `trough` is
   * the same arc two pixels further back, drawn first in shadow.
   */
  private crestVertices(center: Position, part: 'crest' | 'trough'): { positions: Float32Array; alpha: Float32Array } {
    const positions: number[] = [];
    const alpha: number[] = [];
    const unitsPerPixel = 1 / (512 * 2 ** (this.map?.getZoom() ?? 0));
    for (const particle of this.particles) {
      const tail = particle.trail[0];
      const head = particle.trail[particle.trail.length - 1];
      if (!tail || !head || particle.age <= 0) continue;
      const length = Math.hypot(head[0] - tail[0], head[1] - tail[1]);
      if (length === 0) continue;
      const forward: Position = [(head[0] - tail[0]) / length, (head[1] - tail[1]) / length];
      const across: Position = [-forward[1], forward[0]];
      const height = Math.min(particle.magnitude, 5);
      const halfWidth = (6 + 4 * height) * unitsPerPixel;
      const bow = halfWidth * 0.4;
      const strength = Math.sin(Math.PI * Math.min(1, particle.age / WAVE_LIFE_SECONDS)) * (0.55 + 0.09 * height);
      const point = (t: number, back: number): Position => [
        head[0] + across[0] * t * halfWidth - forward[0] * (bow * t * t + back) - center[0],
        head[1] + across[1] * t * halfWidth - forward[1] * (bow * t * t + back) - center[1],
      ];
      const passes = part === 'crest'
        ? [[0, 1], [unitsPerPixel, 0.7]] as const
        : [[2 * unitsPerPixel, 0.9], [3 * unitsPerPixel, 0.45]] as const;
      for (const [back, weight] of passes) {
        for (let step = 0; step < 4; step++) {
          const t0 = -1 + step * 0.5;
          const t1 = t0 + 0.5;
          positions.push(...point(t0, back), ...point(t1, back));
          // The tips fade, so a crest has no hard ends.
          alpha.push(strength * weight * (1 - 0.8 * t0 * t0), strength * weight * (1 - 0.8 * t1 * t1));
        }
      }
    }
    return { positions: new Float32Array(positions), alpha: new Float32Array(alpha) };
  }

  /** The value the tint shows at a point: the layer's own value, or the flow's speed (knots) or wave height. */
  private shadeValue(field: ParticleField, longitude: number, latitude: number): number | null {
    if (this.scalarSamples) return interpolateIdw(this.scalarSamples, longitude, latitude)?.u ?? null;
    const vector = interpolateField(field, longitude, latitude);
    if (!vector) return null;
    return Math.hypot(vector.u, vector.v) * (this.kind === 'waves' ? 1 : KNOTS_PER_MPS);
  }

  /**
   * The layer's tint over the water as a PNG laid on the field bounds. The values are computed on a coarse
   * grid and scaled up smoothly (they are smooth between model nodes anyway), then cut along the coast
   * polygons with a feathered edge: the water mask is built from grid cells, and a hard cut shows its
   * steps. Rows are spaced evenly in Mercator, as MapLibre stretches an image source.
   */
  private shade(field: ParticleField): FieldShade | null {
    if (typeof document === 'undefined') return null;
    const [west, south, east, north] = field.bounds;
    const top = mercator(west, north);
    const bottom = mercator(east, south);
    const aspect = (bottom[1] - top[1]) / (bottom[0] - top[0]);
    const size = (width: number, min: number, max: number) => [width, Math.max(min, Math.min(max, Math.round(width * aspect)))] as const;
    const [valueWidth, valueHeight] = size(160, 16, 320);
    const [width, height] = size(1024, 64, 1536);
    const values = document.createElement('canvas');
    values.width = valueWidth;
    values.height = valueHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const valueContext = values.getContext('2d');
    const context = canvas.getContext('2d');
    if (!valueContext || !context) return null;
    const image = valueContext.createImageData(valueWidth, valueHeight);
    for (let row = 0; row < valueHeight; row++) {
      const latitude = new maplibregl.MercatorCoordinate(top[0], top[1] + (row + 0.5) / valueHeight * (bottom[1] - top[1])).toLngLat().lat;
      for (let column = 0; column < valueWidth; column++) {
        // Land is coloured too, so the coast does not fade towards an empty neighbour; the clip removes it.
        const value = this.shadeValue(field, west + (column + 0.5) / valueWidth * (east - west), latitude);
        if (value === null) continue;
        const [r, g, b, a] = shadeColor(this.kind, value);
        const offset = (row * valueWidth + column) * 4;
        image.data[offset] = r;
        image.data[offset + 1] = g;
        image.data[offset + 2] = b;
        image.data[offset + 3] = a;
      }
    }
    valueContext.putImageData(image, 0, 0);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(values, 0, 0, width, height);
    const clip = (polygons: number[][][][]) => {
      const mask = document.createElement('canvas');
      mask.width = width;
      mask.height = height;
      const maskContext = mask.getContext('2d');
      if (!maskContext) return;
      // Only the alpha of the default black fill matters to destination-in.
      maskContext.filter = `blur(${Math.round(width / 160)}px)`;
      maskContext.beginPath();
      for (const polygon of polygons) {
        for (const ring of polygon) {
          ring.forEach(([longitude, latitude], index) => {
            if (longitude === undefined || latitude === undefined) return;
            const [x, y] = mercator(longitude, latitude);
            const px = (x - top[0]) / (bottom[0] - top[0]) * width;
            const py = (y - top[1]) / (bottom[1] - top[1]) * height;
            if (index === 0) maskContext.moveTo(px, py);
            else maskContext.lineTo(px, py);
          });
          maskContext.closePath();
        }
      }
      maskContext.fill('evenodd');
      context.globalCompositeOperation = 'destination-in';
      context.drawImage(mask, 0, 0);
    };
    if (this.marinePolygons.length > 0) clip(this.marinePolygons);
    if (this.zonePolygon) clip([this.zonePolygon]);
    return { url: canvas.toDataURL('image/png'), coordinates: [[west, north], [east, north], [east, south], [west, south]] };
  }
  private spawn(): Particle {
    const bounds = this.field?.bounds ?? [-9.05, 42.05, -8.4, 42.4];
    for (let attempt = 0; attempt < 30; attempt++) {
      const longitude = bounds[0] + Math.random() * (bounds[2] - bounds[0]);
      const latitude = bounds[1] + Math.random() * (bounds[3] - bounds[1]);
      if (this.isMarine(longitude, latitude)
        && this.field
        && interpolateField(this.field, longitude, latitude)) {
        // A random head start, so the particles of a fresh field do not all expire together. A crest
        // waits instead (negative age, not drawn): appearing halfway through its life it would pop in.
        const age = this.kind === 'waves' ? -Math.random() * WAVE_LIFE_SECONDS : Math.random() * 2.5;
        return { longitude, latitude, age, sinceTrail: 0, magnitude: 0, weight: this.weightAt(longitude, latitude), trail: [mercator(longitude, latitude)] };
      }
    }
    const eligibleSamples = this.field?.samples.filter((candidate) =>
      this.isMarine(candidate.longitude, candidate.latitude)) ?? [];
    const sample = eligibleSamples[Math.floor(Math.random() * (eligibleSamples.length || 1))];
    const longitude = sample?.longitude ?? bounds[0];
    const latitude = sample?.latitude ?? bounds[1];
    return { longitude, latitude, age: 0, sinceTrail: 0, magnitude: 0, weight: this.weightAt(longitude, latitude), trail: [mercator(longitude, latitude)] };
  }

  private weightAt(longitude: number, latitude: number): number {
    const weight = TRAIL_WEIGHT[this.kind];
    const value = weight && this.scalarSamples ? interpolateIdw(this.scalarSamples, longitude, latitude)?.u : undefined;
    return weight && value !== undefined ? weight(value) : 1;
  }

  private isMarine(longitude: number, latitude: number): boolean {
    if (this.zonePolygon && !pointInPolygon(longitude, latitude, this.zonePolygon)) return false;
    if (this.marineMaskGrid) {
      const { bounds, width, height, cells } = this.marineMaskGrid;
      if (!insideBounds(longitude, latitude, bounds)) return false;
      const x = Math.max(0, Math.min(width - 1, Math.floor(
        (longitude - bounds[0]) / (bounds[2] - bounds[0]) * width,
      )));
      const y = Math.max(0, Math.min(height - 1, Math.floor(
        (bounds[3] - latitude) / (bounds[3] - bounds[1]) * height,
      )));
      return cells[y * width + x] === 1;
    }
    return this.marinePolygons.length === 0
      || this.marinePolygons.some((polygon) => pointInPolygon(longitude, latitude, polygon));
  }
}

const rasterizeMarineMask = (
  polygons: number[][][][],
  bounds: [number, number, number, number],
): MarineMaskGrid | null => {
  if (polygons.length === 0 || typeof document === 'undefined') return null;
  const width = 384;
  const longitudeSpan = bounds[2] - bounds[0];
  const latitudeSpan = bounds[3] - bounds[1];
  const height = Math.max(128, Math.min(384, Math.round(width * latitudeSpan / longitudeSpan)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = '#fff';
  context.beginPath();
  for (const polygon of polygons) {
    for (const ring of polygon) {
      ring.forEach((position, index) => {
        const longitude = position[0];
        const latitude = position[1];
        if (longitude === undefined || latitude === undefined) return;
        const x = (longitude - bounds[0]) / longitudeSpan * width;
        const y = (bounds[3] - latitude) / latitudeSpan * height;
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.closePath();
    }
  }
  context.fill('evenodd');
  const rgba = context.getImageData(0, 0, width, height).data;
  const cells = new Uint8Array(width * height);
  for (let index = 0; index < cells.length; index++) {
    cells[index] = rgba[index * 4 + 3]! > 0 ? 1 : 0;
  }
  return { bounds, width, height, cells };
};

const normalizeField = (response: MarineFieldResponse): ParticleField => {
  const grid = response.field?.dataGrid;
  const components = grid?.components ?? {};
  // A wave field has height and direction instead of U/V: turn each node into the vector of its waves.
  const waves = !components['u'] && components['significantHeight'] && components['directionFrom']
    ? components['significantHeight'].map((height, index) => {
        const direction = components['directionFrom']![index];
        return Number.isFinite(height) && Number.isFinite(direction) ? waveVector(height!, direction!) : null;
      })
    : null;
  const u = waves ? waves.map((vector) => vector?.u ?? null) : components['u'] ?? [];
  const v = waves ? waves.map((vector) => vector?.v ?? null) : components['v'] ?? [];
  const samples: VectorSample[] = [];
  const nodeCount = grid?.nodeCount ?? 0;
  for (let index = 0; index < nodeCount; index++) {
    const eastward = u[index];
    const northward = v[index];
    if (!Number.isFinite(eastward) || !Number.isFinite(northward)) continue;
    const longitude = grid?.kind === 'regular'
      ? grid.origin![0] + (index % grid.width!) * grid.spacing![0]
      : grid?.longitude?.[index];
    const latitude = grid?.kind === 'regular'
      ? grid.origin![1] + Math.floor(index / grid.width!) * grid.spacing![1]
      : grid?.latitude?.[index];
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) continue;
    samples.push({ longitude: longitude!, latitude: latitude!, u: eastward!, v: northward! });
  }
  if (samples.length === 0) throw new Error('Marine field contains no valid U/V source nodes');
  const metadataBounds = response.field?.metadata?.boundingBox;
  const bounds: [number, number, number, number] = metadataBounds ?? [
    Math.min(...samples.map((sample) => sample.longitude)),
    Math.min(...samples.map((sample) => sample.latitude)),
    Math.max(...samples.map((sample) => sample.longitude)),
    Math.max(...samples.map((sample) => sample.latitude)),
  ];
  const regularGrid = grid?.kind === 'regular'
    ? {
        width: grid.width!,
        height: grid.height!,
        origin: grid.origin!,
        spacing: grid.spacing!,
        u,
        v,
      }
    : undefined;
  return { samples, bounds, ...(regularGrid ? { regularGrid } : {}) };
};

/** `value` of each point, or of each cell at its centre. `u` carries the value so the IDW can be reused. */
const scalarValues = (collection: FeatureCollection): VectorSample[] => (collection.features ?? []).flatMap((feature) => {
  const value = feature.properties?.value;
  const geometry = feature.geometry;
  if (typeof value !== 'number' || !Number.isFinite(value) || !geometry?.coordinates) return [];
  let position: number[] | undefined;
  if (geometry.type === 'Point') position = geometry.coordinates as number[];
  if (geometry.type === 'Polygon') {
    // Corners without the closing one.
    const corners = (geometry.coordinates as number[][][])[0]?.slice(0, -1) ?? [];
    position = corners.length > 0
      ? [0, 1].map((axis) => corners.reduce((sum, corner) => sum + (corner[axis] ?? 0), 0) / corners.length)
      : undefined;
  }
  const [longitude, latitude] = position ?? [];
  return Number.isFinite(longitude) && Number.isFinite(latitude) ? [{ longitude: longitude!, latitude: latitude!, u: value, v: 0 }] : [];
});

const normalizePolygons = (collection: FeatureCollection): number[][][][] => {
  const polygons: number[][][][] = [];
  for (const feature of collection.features ?? []) {
    if (feature.geometry?.type === 'Polygon') {
      polygons.push(feature.geometry.coordinates as number[][][]);
    } else if (feature.geometry?.type === 'MultiPolygon') {
      polygons.push(...feature.geometry.coordinates as number[][][][]);
    }
  }
  return polygons;
};

const interpolateField = (
  field: ParticleField,
  longitude: number,
  latitude: number,
): { u: number; v: number } | null => {
  const grid = field.regularGrid;
  if (!grid) return interpolateIdw(field.samples, longitude, latitude);

  const fractionalX = (longitude - grid.origin[0]) / grid.spacing[0];
  const fractionalY = (latitude - grid.origin[1]) / grid.spacing[1];
  if (fractionalX < 0 || fractionalY < 0
    || fractionalX > grid.width - 1 || fractionalY > grid.height - 1) return null;
  const left = Math.floor(fractionalX);
  const bottom = Math.floor(fractionalY);
  const right = Math.min(grid.width - 1, left + 1);
  const top = Math.min(grid.height - 1, bottom + 1);
  const x = fractionalX - left;
  const y = fractionalY - bottom;
  const nodes = [
    { index: bottom * grid.width + left, weight: (1 - x) * (1 - y) },
    { index: bottom * grid.width + right, weight: x * (1 - y) },
    { index: top * grid.width + left, weight: (1 - x) * y },
    { index: top * grid.width + right, weight: x * y },
  ];
  let weight = 0;
  let u = 0;
  let v = 0;
  for (const node of nodes) {
    const eastward = grid.u[node.index];
    const northward = grid.v[node.index];
    if (!Number.isFinite(eastward) || !Number.isFinite(northward) || node.weight === 0) continue;
    weight += node.weight;
    u += eastward! * node.weight;
    v += northward! * node.weight;
  }
  return weight > 0 ? { u: u / weight, v: v / weight } : null;
};

const interpolateIdw = (
  samples: VectorSample[],
  longitude: number,
  latitude: number,
): { u: number; v: number } | null => {
  // Keep the four nearest nodes without allocating/sorting an array for every
  // particle on every animation frame.
  const nearestSamples: Array<VectorSample | null> = [null, null, null, null];
  const nearestDistances = [Infinity, Infinity, Infinity, Infinity];
  const longitudeScale = Math.cos(latitude * Math.PI / 180);
  for (const sample of samples) {
    const dx = (sample.longitude - longitude) * longitudeScale;
    const dy = sample.latitude - latitude;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared >= nearestDistances[3]!) continue;
    let slot = 3;
    while (slot > 0 && distanceSquared < nearestDistances[slot - 1]!) {
      nearestDistances[slot] = nearestDistances[slot - 1]!;
      nearestSamples[slot] = nearestSamples[slot - 1]!;
      slot--;
    }
    nearestDistances[slot] = distanceSquared;
    nearestSamples[slot] = sample;
  }
  const exact = nearestSamples[0];
  if (!exact) return null;
  if (nearestDistances[0]! < 1e-12) return exact;
  let totalWeight = 0;
  let u = 0;
  let v = 0;
  for (let index = 0; index < nearestSamples.length; index++) {
    const sample = nearestSamples[index];
    if (!sample) break;
    const weight = 1 / Math.max(1e-12, nearestDistances[index]!);
    totalWeight += weight;
    u += sample.u * weight;
    v += sample.v * weight;
  }
  return { u: u / totalWeight, v: v / totalWeight };
};

const pointInPolygon = (longitude: number, latitude: number, rings: number[][][]): boolean => {
  if (rings.length === 0 || !pointInRing(longitude, latitude, rings[0]!)) return false;
  return !rings.slice(1).some((ring) => pointInRing(longitude, latitude, ring));
};

const pointInRing = (longitude: number, latitude: number, ring: number[][]): boolean => {
  let inside = false;
  for (let current = 0, previous = ring.length - 1; current < ring.length; previous = current++) {
    const x1 = ring[current]?.[0];
    const y1 = ring[current]?.[1];
    const x2 = ring[previous]?.[0];
    const y2 = ring[previous]?.[1];
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) continue;
    if ((y1 > latitude) !== (y2 > latitude)
      && longitude < (x2 - x1) * (latitude - y1) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
};

const insideBounds = (
  longitude: number,
  latitude: number,
  [west, south, east, north]: [number, number, number, number],
): boolean => longitude >= west && longitude <= east && latitude >= south && latitude <= north;

const createProgram = (
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram => {
  const compile = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Unable to allocate WebGL shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) ?? 'Unknown shader error';
      gl.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  };
  const vertex = compile(gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to allocate WebGL program');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program) ?? 'Unknown WebGL link error';
    gl.deleteProgram(program);
    throw new Error(message);
  }
  return program;
};
