import type { RoutingProvider } from './types';

/**
 * GraphHopper is intentionally opt-in. A self-hosted GraphHopper server URL
 * must be supplied by the operator; no paid/public endpoint is assumed.
 *
 * The app keeps Valhalla as the working provider until a real GraphHopper
 * server has been deployed and its truck profile has passed route tests.
 */
export const ROUTING_CONFIG = {
  provider: 'valhalla' as RoutingProvider['id'],
  valhallaUrl: 'https://valhalla1.openstreetmap.de/route',
  graphhopperUrl: '',
  graphhopperProfile: 'truck',
  requestTimeoutMs: 25000,
};

export function getConfiguredGraphHopperUrl(): string {
  const value = ROUTING_CONFIG.graphhopperUrl.trim();
  if (!value) {
    throw new Error(
      'Serverul GraphHopper nu este configurat. Este necesar un server propriu cu profil camion; aplicația nu folosește un endpoint comercial sau inventat.',
    );
  }
  return value.replace(/\/$/, '');
}
