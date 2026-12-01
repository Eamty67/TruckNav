import type { Coordinate } from './types';
import { signsFromOverpass, type RoadSign } from './road-signs';

export type SignDataConfig = { overpassUrl: string; timeoutMs?: number };

/**
 * Fetches mapped signs/signals around the active route.
 * Configure an Overpass-compatible server you are permitted to use; public instances are for
 * light development use only and must not be treated as production infrastructure.
 */
export async function fetchRoadSigns(
  route: Coordinate[], config: SignDataConfig,
): Promise<RoadSign[]> {
  if (!route.length || !config.overpassUrl.trim()) return [];
  const lats = route.map(p => p.latitude), lons = route.map(p => p.longitude);
  const south = Math.min(...lats) - 0.006, north = Math.max(...lats) + 0.006;
  const west = Math.min(...lons) - 0.006, east = Math.max(...lons) + 0.006;
  const bbox = [south, west, north, east].join(',');
  const query = '[out:json][timeout:20];(' +
    'node["highway"~"traffic_signals|stop|give_way|crossing"](' + bbox + ');' +
    'node["traffic_sign"](' + bbox + ');' +
    'node["maxheight"](' + bbox + ');node["maxweight"](' + bbox + ');' +
    'node["maxwidth"](' + bbox + ');node["maxlength"](' + bbox + ');' +
    'node["maxspeed"](' + bbox + ');node["maxspeed:hgv"](' + bbox + ');' +
    'way["maxheight"](' + bbox + ');way["maxweight"](' + bbox + ');' +
    'way["maxwidth"](' + bbox + ');way["maxlength"](' + bbox + ');' +
    ');out center;';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 25000);
  try {
    const response = await fetch(config.overpassUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Serviciul de indicatoare a răspuns HTTP ' + response.status);
    return signsFromOverpass(await response.json());
  } finally { clearTimeout(timer); }
}
