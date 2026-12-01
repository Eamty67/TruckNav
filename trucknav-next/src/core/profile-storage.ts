import AsyncStorage from '@react-native-async-storage/async-storage';
import type { TruckProfile } from './types';
const KEY = '@trucknav-next/truck-profile-v1';
export const DEFAULT_TRUCK_PROFILE: TruckProfile = {
  heightMeters: 4, widthMeters: 2.55, lengthMeters: 16.5,
  grossWeightTons: 40, axleCount: 5, hazardousGoods: [],
};
export async function loadTruckProfile(): Promise<TruckProfile> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULT_TRUCK_PROFILE;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_TRUCK_PROFILE, ...parsed };
  } catch { return DEFAULT_TRUCK_PROFILE; }
}
export async function saveTruckProfile(profile: TruckProfile) {
  if (profile.heightMeters <= 0 || profile.widthMeters <= 0 || profile.lengthMeters <= 0 ||
      profile.grossWeightTons <= 0 || !Number.isInteger(profile.axleCount) || profile.axleCount < 2)
    throw new Error('Verifică dimensiunile, greutatea și numărul de axe.');
  await AsyncStorage.setItem(KEY, JSON.stringify(profile));
}
