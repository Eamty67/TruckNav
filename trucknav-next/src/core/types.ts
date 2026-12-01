export type Coordinate = { latitude: number; longitude: number };
export type TruckProfile = {
  heightMeters: number; widthMeters: number; lengthMeters: number;
  grossWeightTons: number; axleCount: number; axleLoadTons?: number;
  hazardousGoods: string[];
};
export type RouteStep = { instruction: string; distanceMeters: number; durationSeconds: number; coordinate: Coordinate };
export type TruckRoute = {
  id: string; coordinates: Coordinate[]; steps: RouteStep[];
  distanceMeters: number; durationSeconds: number;
};
export type SpeedLimit = { kmh: number | null; source: 'maxspeed:hgv' | 'maxspeed' | 'unknown'; conditional: boolean };
export type CameraPoint = Coordinate & { id: string; maxspeed?: string };
export type RoadAlert = { id: string; kind: 'accident' | 'closure' | 'hazard' | 'police' | 'camera'; coordinate: Coordinate; expiresAt: string };
