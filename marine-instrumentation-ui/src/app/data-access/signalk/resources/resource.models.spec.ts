import { RoutePoint, SKRoute, routeFeature, routePoints } from './resource.models';

describe('routeFeature', () => {
  it('keeps the names of linked waypoints, which may be deleted later', () => {
    const points: RoutePoint[] = [
      { lat: 42, lon: -8, name: 'Cies', waypointId: 'a' },
      { lat: 43, lon: -8, name: 'Turn' },
      { lat: 44, lon: -8, waypointId: 'b' },
    ];
    const feature = routeFeature(points) as { properties: { coordinatesMeta: unknown } };
    expect(routePoints({ feature } as unknown as SKRoute)).toEqual(points);
    // Signal K refuses a point with both a link and a name.
    expect(feature.properties.coordinatesMeta).toEqual([
      { href: '/resources/waypoints/a' }, { name: 'Turn' }, { href: '/resources/waypoints/b' },
    ]);
  });
});
