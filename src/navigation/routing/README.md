# TruckNav routing layer

The routing layer is being separated from the screen and map code.

## Structure

- `types.ts` — provider-neutral truck and route contracts.
- `config.ts` — explicit provider selection and endpoint configuration.
- `providers/graphhopperProvider.ts` — adapter for a self-hosted GraphHopper Directions API.
- The existing Valhalla request remains the production path until the new adapter is integrated and tested against a real truck-profile server.

## Important deployment requirement

GraphHopper is routing software, not a free public truck-routing service. A GraphHopper server must be deployed and loaded with Romania OSM data and a correctly configured truck profile. The profile must enforce vehicle dimensions, weight, axle count, access restrictions and turn restrictions. Merely naming a profile `truck` or sending dimensions from the phone does not prove that the route is legal for a truck.

Do not set `ROUTING_CONFIG.provider` to `graphhopper` until:
1. a reachable server URL is configured;
2. the server's truck profile is verified against known restricted roads in Romania;
3. alternatives, geometry and maneuver instructions are tested;
4. off-route recalculation and GPS map matching are tested on-device.

No API key, paid endpoint, or fabricated server address is included.
