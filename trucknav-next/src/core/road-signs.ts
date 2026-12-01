import type { Coordinate } from './types';

export type RoadSignKind =
  | 'stop' | 'give_way' | 'traffic_signal' | 'no_entry'
  | 'no_motor_vehicles' | 'height_limit' | 'weight_limit'
  | 'width_limit' | 'length_limit' | 'no_overtaking'
  | 'pedestrian_crossing' | 'railway_crossing' | 'roundabout'
  | 'speed_limit' | 'warning' | 'unknown';

export type RoadSign = {
  id: string;
  coordinate: Coordinate;
  kind: RoadSignKind;
  title: string;
  announcement: string;
  value?: string;
  source: 'openstreetmap' | 'camera';
  confidence: number;
};

const valueText = (v?: string) => (v || '').replace(/_/g, ' ').trim();

export function classifyOsmRoadSign(tags: Record<string, string | undefined>): Omit<RoadSign, 'id' | 'coordinate' | 'source' | 'confidence'> | null {
  const highway = tags.highway;
  const traffic = tags.traffic_sign;
  const barrier = tags.barrier;
  const crossing = tags.railway;
  const maxheight = tags.maxheight || tags['maxheight:conditional'];
  const maxweight = tags.maxweight || tags.maxweight:conditional;
  const maxwidth = tags.maxwidth;
  const maxlength = tags.maxlength;
  const maxspeed = tags['maxspeed:hgv'] || tags.maxspeed;

  if (highway === 'traffic_signals' || tags.traffic_signals) {
    return { kind: 'traffic_signal', title: 'Semafor', announcement: 'Atenție, urmează semafor.' };
  }
  if (highway === 'stop' || traffic?.includes('stop')) {
    return { kind: 'stop', title: 'STOP', announcement: 'Atenție, urmează indicator STOP. Oprește complet.' };
  }
  if (highway === 'give_way' || traffic?.includes('give_way')) {
    return { kind: 'give_way', title: 'Cedează trecerea', announcement: 'Atenție, urmează indicator Cedează trecerea.' };
  }
  if (traffic?.includes('no_entry') || tags.access === 'no' && tags.oneway === '-1') {
    return { kind: 'no_entry', title: 'Acces interzis', announcement: 'Atenție, acces interzis pe acest drum.' };
  }
  if (traffic?.includes('no_motor_vehicles') || tags.motor_vehicle === 'no') {
    return { kind: 'no_motor_vehicles', title: 'Acces interzis autovehiculelor', announcement: 'Atenție, acces interzis autovehiculelor.' };
  }
  if (maxheight) return { kind: 'height_limit', title: 'Limită de înălțime', value: valueText(maxheight), announcement: 'Atenție, restricție de înălțime: ' + valueText(maxheight) + '.' };
  if (maxweight) return { kind: 'weight_limit', title: 'Limită de tonaj', value: valueText(maxweight), announcement: 'Atenție, restricție de greutate: ' + valueText(maxweight) + '.' };
  if (maxwidth) return { kind: 'width_limit', title: 'Limită de lățime', value: valueText(maxwidth), announcement: 'Atenție, restricție de lățime: ' + valueText(maxwidth) + '.' };
  if (maxlength) return { kind: 'length_limit', title: 'Limită de lungime', value: valueText(maxlength), announcement: 'Atenție, restricție de lungime: ' + valueText(maxlength) + '.' };
  if (maxspeed) return { kind: 'speed_limit', title: 'Limită de viteză', value: valueText(maxspeed), announcement: 'Atenție, urmează limită de viteză ' + valueText(maxspeed) + '.' };
  if (highway === 'crossing' || tags.crossing) return { kind: 'pedestrian_crossing', title: 'Trecere de pietoni', announcement: 'Atenție, urmează trecere de pietoni.' };
  if (crossing === 'level_crossing' || tags.railway === 'crossing') return { kind: 'railway_crossing', title: 'Trecere la nivel cu calea ferată', announcement: 'Atenție, trecere la nivel cu calea ferată.' };
  if (tags.junction === 'roundabout') return { kind: 'roundabout', title: 'Sens giratoriu', announcement: 'Atenție, urmează sens giratoriu.' };
  if (barrier === 'bollard' || tags.tourism === 'information') return null;
  if (traffic || tags.traffic_sign) return { kind: 'warning', title: 'Indicator rutier', announcement: 'Atenție, indicator rutier.' };
  return null;
}

function haversine(a: Coordinate, b: Coordinate) {
  const r = (x: number) => x * Math.PI / 180;
  const dLat = r(b.latitude - a.latitude), dLon = r(b.longitude - a.longitude);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

/** Announces each mapped feature once as the truck approaches it. */
export class RoadSignAnnouncer {
  private spoken = new Map<string, number>();
  constructor(private readonly firstDistanceMeters = 350, private readonly repeatDistanceMeters = 0) {}
  update(position: Coordinate, signs: RoadSign[]) {
    const due: { sign: RoadSign; distanceMeters: number }[] = [];
    for (const sign of signs) {
      const d = haversine(position, sign.coordinate);
      if (d > this.firstDistanceMeters) {
        if (d > this.firstDistanceMeters + 150) this.spoken.delete(sign.id);
        continue;
      }
      const last = this.spoken.get(sign.id);
      if (last == null || (this.repeatDistanceMeters > 0 && last - d >= this.repeatDistanceMeters)) {
        this.spoken.set(sign.id, d);
        due.push({ sign, distanceMeters: Math.round(d) });
      }
    }
    return due.sort((a, b) => a.distanceMeters - b.distanceMeters);
  }
  reset() { this.spoken.clear(); }
}

/** Convert Overpass JSON elements (nodes and ways with centers) into sign records. */
export function signsFromOverpass(data: any): RoadSign[] {
  const out: RoadSign[] = [];
  for (const element of data?.elements || []) {
    const coordinate = element.type === 'node'
      ? { latitude: Number(element.lat), longitude: Number(element.lon) }
      : element.center
        ? { latitude: Number(element.center.lat), longitude: Number(element.center.lon) }
        : null;
    if (!coordinate || !Number.isFinite(coordinate.latitude) || !Number.isFinite(coordinate.longitude)) continue;
    const classified = classifyOsmRoadSign(element.tags || {});
    if (!classified) continue;
    out.push({
      id: 'osm-' + element.type + '-' + element.id,
      coordinate, ...classified, source: 'openstreetmap', confidence: 1,
    });
  }
  return out;
}
