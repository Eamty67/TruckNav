import type { Coordinate, TruckProfile, TruckRoute } from './types';
import { ValhallaClient } from './valhalla';

const distance = (a: Coordinate, b: Coordinate) => {
  const r = (x: number) => x * Math.PI / 180;
  const d1 = r(b.latitude - a.latitude), d2 = r(b.longitude - a.longitude);
  const x = Math.sin(d1 / 2) ** 2 + Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(d2 / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
};
function segmentDistance(p: Coordinate, a: Coordinate, b: Coordinate) {
  const sx = 111320 * Math.cos(p.latitude * Math.PI / 180), sy = 111320;
  const bx = (b.longitude - a.longitude) * sx, by = (b.latitude - a.latitude) * sy;
  const px = (p.longitude - a.longitude) * sx, py = (p.latitude - a.latitude) * sy;
  const len = bx * bx + by * by, t = len ? Math.max(0, Math.min(1, (px * bx + py * by) / len)) : 0;
  return Math.hypot(px - t * bx, py - t * by);
}
export function distanceFromRoute(p: Coordinate, route: Coordinate[]) {
  if (!route.length) return Infinity;
  if (route.length === 1) return distance(p, route[0]);
  let best = Infinity;
  for (let i = 1; i < route.length; i++) best = Math.min(best, segmentDistance(p, route[i - 1], route[i]));
  return best;
}

/** One authoritative route. A reroute cancels the previous request and always starts at the latest GPS fix. */
export class NavigationController {
  private routeValue: TruckRoute | null = null;
  private rerouting = false;
  private lastRerouteAt = 0;
  private offRouteCount = 0;
  private latestFix: Coordinate | null = null;
  private stopped = false;
  constructor(private router: ValhallaClient, private profile: TruckProfile,
    private onRoute: (route: TruckRoute) => void, private onError: (message: string) => void) {}
  get route() { return this.routeValue; }
  get isRerouting() { return this.rerouting; }
  setProfile(profile: TruckProfile) { this.profile = profile; }
  async start(origin: Coordinate, destination: Coordinate) { this.stopped = false; await this.replaceRoute(origin, destination); }
  stop() { this.stopped = true; this.router.cancel(); this.routeValue = null; this.rerouting = false; this.offRouteCount = 0; }
  async onGpsFix(fix: Coordinate, destination: Coordinate) {
    if (this.stopped) return;
    this.latestFix = fix;
    if (!this.routeValue || this.rerouting) return;
    const offBy = distanceFromRoute(fix, this.routeValue.coordinates);
    this.offRouteCount = offBy > 65 ? this.offRouteCount + 1 : 0;
    if (this.offRouteCount >= 2 && Date.now() - this.lastRerouteAt > 8000) {
      this.offRouteCount = 0; await this.replaceRoute(this.latestFix || fix, destination);
    }
  }
  private async replaceRoute(origin: Coordinate, destination: Coordinate) {
    if (this.stopped) return;
    this.rerouting = true; this.lastRerouteAt = Date.now();
    try {
      const route = await this.router.route(this.latestFix || origin, destination, this.profile);
      if (this.stopped) return;
      this.routeValue = route; this.onRoute(route);
    } catch (e: any) { if (!this.stopped && e?.name !== 'AbortError') this.onError(String(e?.message || e)); }
    finally { this.rerouting = false; }
  }
}
