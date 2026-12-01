import type { CameraPoint, Coordinate, SpeedLimit } from './types';
const distanceMeters = (a: Coordinate, b: Coordinate) => {
  const r = (x: number) => x * Math.PI / 180;
  const d1 = r(b.latitude - a.latitude), d2 = r(b.longitude - a.longitude);
  const x = Math.sin(d1 / 2) ** 2 + Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(d2 / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
};
export function parseSpeedLimit(tags: Record<string, string | undefined>): SpeedLimit {
  const parse = (raw?: string) => {
    if (!raw) return null;
    const value = raw.trim().toLowerCase();
    if (/^(none|signals|variable|walk|national)$/.test(value)) return null;
    const match = value.match(/^(\d+(?:\.\d+)?)\s*(mph|km\/h|kmh)?$/);
    if (!match) return null;
    const n = Number(match[1]);
    return Math.round(match[2] === 'mph' ? n * 1.609344 : n);
  };
  const hgv = parse(tags['maxspeed:hgv']);
  if (hgv != null) return { kmh: hgv, source: 'maxspeed:hgv', conditional: !!tags['maxspeed:hgv:conditional'] };
  const general = parse(tags.maxspeed);
  if (general != null) return { kmh: general, source: 'maxspeed', conditional: !!tags['maxspeed:conditional'] };
  return { kmh: null, source: 'unknown', conditional: false };
}

export class SpeedAlertState {
  private lastAnnounced = -1;
  update(speedKmh: number, limit: SpeedLimit): string | null {
    if (limit.kmh == null || !Number.isFinite(speedKmh)) { this.lastAnnounced = -1; return null; }
    const excess = Math.floor((speedKmh - limit.kmh) / 5) * 5;
    if (excess < 5) { this.lastAnnounced = -1; return null; }
    if (excess > 50) {
      if (this.lastAnnounced < 55) { this.lastAnnounced = 55; return 'Depășești limita cu peste 50 de kilometri pe oră.'; }
      return null;
    }
    if (excess > this.lastAnnounced) {
      this.lastAnnounced = excess;
      return 'Atenție, depășești limita cu ' + excess + ' kilometri pe oră.';
    }
    return null;
  }
}
export class CameraAlertState {
  private announced = new Map<string, number>();
  nearby(position: Coordinate, cameras: CameraPoint[]) {
    const alerts: { camera: CameraPoint; distance: number; message: string }[] = [];
    for (const camera of cameras) {
      const d = distanceMeters(position, camera);
      if (d > 1500) { this.announced.delete(camera.id); continue; }
      const previous = this.announced.get(camera.id);
      if (previous == null || previous - d >= 500) {
        this.announced.set(camera.id, d);
        alerts.push({ camera, distance: Math.round(d), message: previous == null
          ? 'Atenție, cameră radar în aproximativ ' + Math.round(d / 100) * 100 + ' de metri.'
          : 'Cameră radar. Mai sunt aproximativ ' + Math.round(d / 100) * 100 + ' de metri.' });
      }
    }
    return alerts;
  }
}
