import type { Coordinate, TruckProfile, TruckRoute, RouteStep } from './types';

export type ValhallaConfig = { baseUrl: string; timeoutMs?: number };
const finitePositive = (n: number) => Number.isFinite(n) && n > 0;
const point = (p: any): Coordinate => ({ latitude: Number(p.lat), longitude: Number(p.lon) });

function decodePolyline6(encoded: string): Coordinate[] {
  let index = 0, lat = 0, lon = 0;
  const out: Coordinate[] = [];
  const read = () => {
    let result = 0, shift = 0, byte = 0;
    do {
      if (index >= encoded.length) throw new Error('Geometrie Valhalla incompletă.');
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift; shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    lat += read(); lon += read();
    out.push({ latitude: lat / 1e6, longitude: lon / 1e6 });
  }
  return out;
}

function truckCosting(profile: TruckProfile) {
  for (const [name, value] of Object.entries({
    height: profile.heightMeters, width: profile.widthMeters,
    length: profile.lengthMeters, weight: profile.grossWeightTons,
  })) if (!finitePositive(value)) throw new Error('Profil camion invalid: ' + name);
  if (!Number.isInteger(profile.axleCount) || profile.axleCount < 2) throw new Error('Număr de axe invalid.');
  const truck: Record<string, unknown> = {
    height: profile.heightMeters, width: profile.widthMeters,
    length: profile.lengthMeters, weight: profile.grossWeightTons * 1000,
    axle_count: profile.axleCount, use_truck_route: true,
  };
  if (profile.axleLoadTons && finitePositive(profile.axleLoadTons)) truck.axle_load = profile.axleLoadTons * 1000;
  if (profile.hazardousGoods?.length) truck.hazmat = profile.hazardousGoods;
  return truck;
}

export class ValhallaClient {
  private sequence = 0;
  private activeController: AbortController | null = null;
  constructor(private config: ValhallaConfig) {}

  cancel() { this.sequence++; this.activeController?.abort(); this.activeController = null; }

  async route(origin: Coordinate, destination: Coordinate, profile: TruckProfile): Promise<TruckRoute> {
    if (!this.config.baseUrl.trim()) throw new Error('Configurează adresa serverului Valhalla. Nu există un server public garantat.');
    this.cancel();
    const requestId = ++this.sequence;
    const controller = new AbortController(); this.activeController = controller;
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 25000);
    try {
      const body = {
        locations: [
          { lat: origin.latitude, lon: origin.longitude, type: 'break' },
          { lat: destination.latitude, lon: destination.longitude, type: 'break' },
        ],
        costing: 'truck', costing_options: { truck: truckCosting(profile) },
        units: 'kilometers', language: 'ro-RO', directions_options: { units: 'kilometers' },
        exclude_restricted: true,
      };
      const response = await fetch(this.config.baseUrl.replace(/\/$/, '') + '/route', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: controller.signal,
      });
      if (!response.ok) throw new Error('Valhalla HTTP ' + response.status);
      const data: any = await response.json();
      if (requestId !== this.sequence) throw new Error('Cerere de rutare înlocuită.');
      const trip = data.trip;
      if (!trip?.legs?.length) throw new Error(data.error || 'Valhalla nu a găsit un traseu pentru profilul camionului.');
      const coordinates: Coordinate[] = [];
      const steps: RouteStep[] = [];
      for (const leg of trip.legs) {
        const shape = typeof leg.shape === 'string' ? decodePolyline6(leg.shape) : [];
        coordinates.push(...shape);
        for (const m of leg.maneuvers || []) {
          const loc = m.begin_shape_index != null ? shape[m.begin_shape_index] : undefined;
          if (loc) steps.push({
            instruction: String(m.instruction || 'Continuă pe traseu'),
            distanceMeters: Number(m.length || 0) * 1000,
            durationSeconds: Number(m.time || 0),
            coordinate: loc,
          });
        }
      }
      if (!coordinates.length) throw new Error('Valhalla a returnat un traseu fără geometrie.');
      return {
        id: String(data.id || requestId), coordinates, steps,
        distanceMeters: Number(trip.summary?.length || 0) * 1000,
        durationSeconds: Number(trip.summary?.time || 0),
      };
    } finally { clearTimeout(timeout); if (this.activeController === controller) this.activeController = null; }
  }
}
