import { getConfiguredGraphHopperUrl, ROUTING_CONFIG } from '../config';
import type { CalculatedRoute, Coordinate, RouteRequest, RoutingProvider } from '../types';

type GraphHopperResponse = {
  paths?: Array<{
    points?: { coordinates?: number[][] };
    distance?: number;
    time?: number;
    instructions?: Array<{
      text?: string;
      interval?: number[];
      distance?: number;
    }>;
    message?: string;
  }>;
  message?: string;
};

function toCoordinate(pair: number[]): Coordinate | null {
  const longitude = Number(pair?.[0]);
  const latitude = Number(pair?.[1]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

/**
 * Adapter for a self-hosted GraphHopper Directions API.
 * This adapter is not selected by default until the server is configured.
 * Vehicle dimensions must also be enforced by the server's truck profile;
 * sending dimensions alone does not guarantee legal truck routing.
 */
export const graphHopperProvider: RoutingProvider = {
  id: 'graphhopper',

  async calculate(request: RouteRequest): Promise<CalculatedRoute[]> {
    const baseUrl = getConfiguredGraphHopperUrl();
    const url = new URL(baseUrl + '/route');
    url.searchParams.set('profile', ROUTING_CONFIG.graphhopperProfile);
    url.searchParams.set('points_encoded', 'false');
    url.searchParams.set('instructions', 'true');
    url.searchParams.set('locale', request.language || 'ro');
    url.searchParams.set('algorithm', 'alternative_route');
    url.searchParams.set('alternative_route.max_paths', String(
      Math.max(1, Math.min(3, request.alternatives + 1)),
    ));
    url.searchParams.append('point', `${request.origin.latitude},${request.origin.longitude}`);
    url.searchParams.append('point', `${request.destination.latitude},${request.destination.longitude}`);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ROUTING_CONFIG.requestTimeoutMs);
    try {
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      const data = await response.json() as GraphHopperResponse;
      if (!response.ok || !Array.isArray(data.paths) || !data.paths.length) {
        throw new Error(data.message || `GraphHopper a răspuns cu HTTP ${response.status}.`);
      }

      return data.paths.map((path, index) => {
        const geometry = (path.points?.coordinates || [])
          .map(toCoordinate)
          .filter((point): point is Coordinate => point !== null);
        if (geometry.length < 2) {
          throw new Error('GraphHopper a returnat o geometrie de traseu invalidă.');
        }
        const instructions = (path.instructions || []).map((item) => {
          const pointIndex = Math.max(0, Math.min(
            geometry.length - 1,
            Number(item.interval?.[0] ?? 0),
          ));
          return {
            text: String(item.text || 'Continuați pe traseu'),
            coordinate: geometry[pointIndex],
            distanceMeters: Number(item.distance) || 0,
          };
        });
        return {
          id: `graphhopper-${index}`,
          geometry,
          distanceMeters: Number(path.distance) || 0,
          durationSeconds: Math.round((Number(path.time) || 0) / 1000),
          instructions,
          provider: 'graphhopper' as const,
        };
      });
    } finally {
      clearTimeout(timeout);
    }
  },
};
