export type Coordinate = { latitude: number; longitude: number };

export type TruckProfile = {
  heightMeters: number;
  widthMeters: number;
  lengthMeters: number;
  weightTons: number;
  axleCount: number;
};

export type RouteInstruction = {
  text: string;
  coordinate: Coordinate;
  distanceMeters?: number;
};

export type CalculatedRoute = {
  id: string;
  geometry: Coordinate[];
  distanceMeters: number;
  durationSeconds: number;
  instructions: RouteInstruction[];
  provider: 'valhalla' | 'graphhopper';
};

export type RouteRequest = {
  origin: Coordinate;
  destination: Coordinate;
  truck: TruckProfile;
  alternatives: number;
  language: string;
};

export interface RoutingProvider {
  readonly id: 'valhalla' | 'graphhopper';
  calculate(request: RouteRequest): Promise<CalculatedRoute[]>;
}
