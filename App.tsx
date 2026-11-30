import React, {useEffect, useRef, useState} from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Alert, ScrollView, Keyboard, Linking, ActivityIndicator,
  PermissionsAndroid, Platform, NativeModules, StatusBar
} from 'react-native';
import MapView, {AnimatedRegion, Marker, Polyline, UrlTile} from 'react-native-maps';
import Geolocation from '@react-native-community/geolocation';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DrivingTimes from './DrivingTimes';

type Coordinates = {latitude: number; longitude: number};
type TruckSettings = {
  height: string;
  width: string;
  length: string;
  weight: string;
  axles: string;
};
type SavedDestination = {id: string; name: string};
type SpeedCamera = {id: string; latitude: number; longitude: number; maxspeed?: string};
type RouteStep = {instruction: string; coordinate: Coordinates};
type TrafficFeature = {id: string; latitude: number; longitude: number; kind: 'SEMAFOR' | 'INDICATOR'; label: string; distance?: number};

function trafficVoiceMessage(feature: TrafficFeature): string {
  const label = feature.label.toUpperCase();
  if (label.includes('SEMAFOR')) return 'Atenție, semafor în față. Respectă culoarea semaforului. La roșu oprește înainte de linia de oprire. La galben oprește dacă poți face acest lucru în siguranță.';
  if (label.includes('STOP')) return 'Atenție, indicator STOP. Oprește complet înainte de linia de oprire sau, dacă nu există, înainte de intersecție. Acordă prioritate și pornește numai când este sigur.';
  if (label.includes('CEDEAZĂ') || label.includes('CEDEAZA')) return 'Atenție, Cedează trecerea. Redu viteza și acordă prioritate vehiculelor care au acest drept. Oprește dacă este necesar.';
  if (label.includes('LIMITĂ') || label.includes('LIMITA')) return `Atenție, ${feature.label.replace(/^LIMITĂ/i, 'limită de viteză')}. Adaptează viteza și nu depăși limita indicată.`;
  if (label.includes('NO ENTRY') || label.includes('NO_ENTRY') || label.includes('INTERZIS')) return 'Atenție, acces interzis. Nu intra pe acest sector de drum.';
  if (label.includes('NO PARKING') || label.includes('NO_PARKING')) return 'Atenție, oprirea sau staționarea poate fi restricționată. Verifică indicatorul și respectă interdicția.';
  if (label.includes('ROUNDABOUT') || label.includes('GIRATOR')) return 'Atenție, sens giratoriu. Redu viteza, respectă indicatoarele și acordă prioritate conform semnalizării.';
  if (label.includes('RAILWAY') || label.includes('CALE_FERATĂ')) return 'Atenție, trecere la nivel cu calea ferată. Redu viteza, respectă semnalele și oprește dacă semnalizarea o impune.';
  if (label.includes('INDICATOR:')) return `Atenție, urmează ${feature.label.replace(/^INDICATOR:\s*/i, '').replace(/_/g, ' ')}. Citește indicatorul și respectă obligația sau restricția indicată.`;
  return 'Atenție, indicator rutier în față. Verifică semnul și respectă obligația indicată.';
}

const INITIAL_REGION = {
  latitude: 44.4268,
  longitude: 26.1025,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const VALHALLA_ROUTING_URL = 'https://valhalla1.openstreetmap.de/route';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

// Decode Valhalla polyline6 geometry.
function decodePolyline6(encoded: string): Coordinates[] {
  const points: Coordinates[] = [];
  let index = 0, latitude = 0, longitude = 0;
  const readValue = (): number => {
    let result = 0, shift = 0, byte: number;
    do {
      if (index >= encoded.length) throw new Error('Geometria traseului este incompletă.');
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) throw new Error('Geometria traseului este invalidă.');
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return (result & 1) ? ~(result >> 1) : (result >> 1);
  };
  while (index < encoded.length) {
    latitude += readValue();
    longitude += readValue();
    points.push({latitude: latitude / 1000000, longitude: longitude / 1000000});
  }
  return points;
}

function distanceMeters(a: Coordinates, b: Coordinates): number {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const lat1 = rad(a.latitude);
  const lat2 = rad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

type RouteMatch = {coordinate: Coordinates; heading: number; distance: number};

function snapToRoute(position: Coordinates, route: Coordinates[]): RouteMatch | null {
  if (route.length < 2) return null;
  const toRadians = (value: number) => value * Math.PI / 180;
  let best: RouteMatch | null = null;
  const latitudeScale = 111320;
  const longitudeScale = 111320 * Math.cos(toRadians(position.latitude));

  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const ax = (a.longitude - position.longitude) * longitudeScale;
    const ay = (a.latitude - position.latitude) * latitudeScale;
    const bx = (b.longitude - position.longitude) * longitudeScale;
    const by = (b.latitude - position.latitude) * latitudeScale;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared)) : 0;
    const projected = {
      latitude: a.latitude + (b.latitude - a.latitude) * t,
      longitude: a.longitude + (b.longitude - a.longitude) * t,
    };
    const distance = distanceMeters(position, projected);
    if (!best || distance < best.distance) {
      const lat1 = toRadians(a.latitude);
      const lat2 = toRadians(b.latitude);
      const dLon = toRadians(b.longitude - a.longitude);
      const y = Math.sin(dLon) * Math.cos(lat2);
      const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
      const heading = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
      best = {coordinate: projected, heading, distance};
    }
  }
  return best && best.distance <= 70 ? best : null;
}

function numberOrThrow(value: string, label: string): number {
  const parsed = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Verifică valoarea pentru ${label}.`);
  }
  return parsed;
}

export default function App() {
  const mapRef = useRef<any>(null);
  const watchRef = useRef<number | null>(null);
  const truckAnimatedCoordinate = useRef(new AnimatedRegion({
    latitude: INITIAL_REGION.latitude,
    longitude: INITIAL_REGION.longitude,
  })).current;

  const [position, setPosition] = useState<Coordinates | null>(null);
  const [gpsSpeedKmh, setGpsSpeedKmh] = useState<number | null>(null);
  const [gpsTimestamp, setGpsTimestamp] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [destination, setDestination] = useState('');
  const [routeCoords, setRouteCoords] = useState<Coordinates[]>([]);
  const [loading, setLoading] = useState(false);
  const [navigation, setNavigation] = useState(false);
  const [isDriving, setIsDriving] = useState(false);
  const [gpsHeading, setGpsHeading] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showDrivingTimes, setShowDrivingTimes] = useState(false);
  const [routeSummary, setRouteSummary] = useState('');
  const [routeInstructions, setRouteInstructions] = useState<string[]>([]);
  const [routeSteps, setRouteSteps] = useState<RouteStep[]>([]);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [trafficFeatures, setTrafficFeatures] = useState<TrafficFeature[]>([]);
  const [activeTrafficIndex, setActiveTrafficIndex] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const lastAnnouncedTrafficId = useRef<string | null>(null);
  const announcedTrafficStage = useRef(0);
  const [speedCameras, setSpeedCameras] = useState<SpeedCamera[]>([]);
  const [routeSpeedLimits, setRouteSpeedLimits] = useState<string[]>([]);
  const [savedDestinations, setSavedDestinations] = useState<SavedDestination[]>([]);
  const [truck, setTruck] = useState<TruckSettings>({
    height: '4.00',
    width: '2.55',
    length: '16.50',
    weight: '40',
    axles: '5',
  });

  useEffect(() => {
    loadSettings();
    return () => {
      if (watchRef.current !== null) Geolocation.clearWatch(watchRef.current);
    };
  }, []);

  useEffect(() => {
    if (mapReady && position && routeCoords.length < 2) {
      mapRef.current?.animateToRegion(
        {...position, latitudeDelta: 0.06, longitudeDelta: 0.06},
        500,
      );
    }
  }, [mapReady, position, routeCoords.length]);

  useEffect(() => {
    if (!isDriving || !position || routeSteps.length === 0) return;
    const next = routeSteps[activeStepIndex];
    if (next && distanceMeters(position, next.coordinate) < 45 && activeStepIndex < routeSteps.length - 1) {
      setActiveStepIndex(index => Math.min(index + 1, routeSteps.length - 1));
    }
  }, [isDriving, position, routeSteps, activeStepIndex]);

  useEffect(() => {
    if (!isDriving || !position || trafficFeatures.length === 0) return;
    const next = trafficFeatures[activeTrafficIndex];
    if (!next) return;
    const distance = distanceMeters(position, next);
    if (lastAnnouncedTrafficId.current !== next.id) {
      lastAnnouncedTrafficId.current = next.id;
      announcedTrafficStage.current = 0;
    }
    if (voiceEnabled && distance <= 300 && announcedTrafficStage.current < 1) {
      NativeModules.TrafficVoice?.speak(trafficVoiceMessage(next));
      announcedTrafficStage.current = 1;
    }
    if (voiceEnabled && distance <= 80 && announcedTrafficStage.current < 2) {
      NativeModules.TrafficVoice?.speak(`În aproximativ 80 de metri: ${trafficVoiceMessage(next)}`);
      announcedTrafficStage.current = 2;
    }
    if (distance < 15 && activeTrafficIndex < trafficFeatures.length - 1) {
      setActiveTrafficIndex(index => Math.min(index + 1, trafficFeatures.length - 1));
    }
  }, [isDriving, position, trafficFeatures, activeTrafficIndex, voiceEnabled]);

  useEffect(() => {
    if (!position) return;
    const match = isDriving ? snapToRoute(position, routeCoords) : null;
    const target = match?.coordinate ?? position;
    truckAnimatedCoordinate.timing({
      latitude: target.latitude,
      longitude: target.longitude,
      duration: isDriving ? 1400 : 450,
      useNativeDriver: false,
    }).start();
  }, [position, routeCoords, isDriving, truckAnimatedCoordinate]);

  useEffect(() => {
    if (!isDriving || !mapReady || !position) return;
    const match = snapToRoute(position, routeCoords);
    const center = match?.coordinate ?? position;
    const heading = match?.heading ?? gpsHeading;
    mapRef.current?.animateCamera({center, zoom: 17, pitch: 48, heading}, {duration: 1300});
  }, [isDriving, mapReady, position, gpsHeading, routeCoords]);

  useEffect(() => {
    if (mapReady && routeCoords.length >= 2) {
      const timer = setTimeout(() => {
        mapRef.current?.fitToCoordinates(routeCoords, {
          edgePadding: {top: 90, right: 45, bottom: 230, left: 45},
          animated: true,
        });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [mapReady, routeCoords]);

  async function loadSettings() {
    try {
      const [savedTruck, savedPlaces, savedVoice] = await Promise.all([
        AsyncStorage.getItem('truck_settings'),
        AsyncStorage.getItem('saved_destinations'),
        AsyncStorage.getItem('voice_announcements'),
      ]);
      await AsyncStorage.removeItem('here_api_key');
      if (savedTruck) setTruck({...truck, ...JSON.parse(savedTruck)});
      if (savedPlaces) setSavedDestinations(JSON.parse(savedPlaces));
      if (savedVoice !== null) setVoiceEnabled(savedVoice !== 'false');
    } catch (error) {
      console.log('Eroare la încărcarea setărilor:', error);
    }
  }

  async function toggleVoiceAnnouncements() {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    try {
      await AsyncStorage.setItem('voice_announcements', String(next));
      if (!next) NativeModules.TrafficVoice?.stop();
    } catch (error) {
      console.log('Setarea anunțurilor vocale nu a putut fi salvată:', error);
    }
  }

  async function saveSettings() {
    try {
      await AsyncStorage.setItem('truck_settings', JSON.stringify(truck));
      Alert.alert('Succes', 'Setările camionului au fost salvate. Rutarea gratuită nu necesită cheie API.');
      setShowSettings(false);
    } catch (error) {
      Alert.alert('Eroare', 'Setările nu au putut fi salvate.');
    }
  }

  async function requestGPS() {
    if (Platform.OS === 'android') {
      const permission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
        Alert.alert('GPS', 'Permisiunea GPS este necesară pentru poziția camionului.');
        return;
      }
    }

    // Nu pornim un serviciu Android în fundal la simpla cerere GPS.
    // Acesta va fi folosit doar din funcția dedicată de monitorizare a timpilor.
    Geolocation.getCurrentPosition(
      location => {
        const coords = {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        };
        setPosition(coords);
        setGpsSpeedKmh(location.coords.speed != null && location.coords.speed >= 0 ? location.coords.speed * 3.6 : 0);
        setGpsTimestamp(Date.now());
        if (location.coords.heading != null && location.coords.heading >= 0) setGpsHeading(location.coords.heading);
        mapRef.current?.animateToRegion({...coords, latitudeDelta: 0.04, longitudeDelta: 0.04});
      },
      error => {
        console.log('GPS current position:', error);
        Alert.alert('Poziție camion indisponibilă', 'Activează Localizarea/GPS în telefon și permite accesul TruckNav la locație. Apoi apasă din nou butonul GPS.');
      },
      {enableHighAccuracy: true, timeout: 30000, maximumAge: 0},
    );

    watchRef.current = Geolocation.watchPosition(
      location => {
        setPosition({
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        });
        setGpsSpeedKmh(location.coords.speed != null && location.coords.speed >= 0 ? location.coords.speed * 3.6 : 0);
        setGpsTimestamp(Date.now());
        if (location.coords.heading != null && location.coords.heading >= 0) setGpsHeading(location.coords.heading);
      },
      error => console.log('GPS watch:', error),
      {enableHighAccuracy: true, distanceFilter: 5, interval: 2000, fastestInterval: 1000, maximumAge: 0},
    );
  }

  async function geocodeDestination(query: string): Promise<Coordinates> {
    const url = `${NOMINATIM_URL}?format=jsonv2&limit=1&countrycodes=ro&q=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: {'Accept': 'application/json', 'User-Agent': 'TruckNavRomania/1.0'},
    });
    if (!response.ok) throw new Error(`Căutarea adresei a eșuat (HTTP ${response.status}).`);
    const results = await response.json();
    if (!Array.isArray(results) || results.length === 0) {
      throw new Error('Destinația nu a fost găsită în România. Încearcă localitatea și strada.');
    }
    return {latitude: Number(results[0].lat), longitude: Number(results[0].lon)};
  }

  async function loadSpeedCameras(points: Coordinates[]) {
    setSpeedCameras([]);
    if (points.length < 2) return;
    const latitudes = points.map(point => point.latitude);
    const longitudes = points.map(point => point.longitude);
    const south = Math.max(43.3, Math.min(...latitudes) - 0.015);
    const north = Math.min(48.4, Math.max(...latitudes) + 0.015);
    const west = Math.max(20.2, Math.min(...longitudes) - 0.02);
    const east = Math.min(29.9, Math.max(...longitudes) + 0.02);
    if (south >= north || west >= east) {
      setSpeedCameras([]);
      return;
    }
    const query = `[out:json][timeout:20];node[highway=speed_camera](${south},${west},${north},${east});out body;`;
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
      const data = await response.json();
      const cameras: SpeedCamera[] = (data.elements || []).map((item: any) => ({
        id: String(item.id),
        latitude: Number(item.lat),
        longitude: Number(item.lon),
        maxspeed: item.tags?.maxspeed ? String(item.tags.maxspeed) : undefined,
      })).filter((item: SpeedCamera) => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
      setSpeedCameras(cameras);
    } catch (error) {
      console.log('Camere radar OSM indisponibile:', error);
      setSpeedCameras([]);
    }
  }

  async function loadTrafficFeatures(points: Coordinates[]) {
    setTrafficFeatures([]);
    setActiveTrafficIndex(0);
    if (points.length < 2) return;
    const south = Math.max(43.3, Math.min(...points.map(p => p.latitude)) - 0.008);
    const north = Math.min(48.4, Math.max(...points.map(p => p.latitude)) + 0.008);
    const west = Math.max(20.2, Math.min(...points.map(p => p.longitude)) - 0.01);
    const east = Math.min(29.9, Math.max(...points.map(p => p.longitude)) + 0.01);
    if (south >= north || west >= east) return;
    const query = `[out:json][timeout:25];(node["highway"="traffic_signals"](${south},${west},${north},${east});node["traffic_sign"](${south},${west},${north},${east});node["highway"="stop"](${south},${west},${north},${east});node["highway"="give_way"](${south},${west},${north},${east});node["maxspeed"](${south},${west},${north},${east}););out body;`;
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
      const data = await response.json();
      const features: TrafficFeature[] = (data.elements || []).map((item: any) => {
        const tags = item.tags || {};
        const isSignal = tags.highway === 'traffic_signals';
        let label = isSignal ? 'SEMAFOR' : tags.highway === 'stop' ? 'STOP' : tags.highway === 'give_way' ? 'CEDEAZĂ TRECEREA' : tags.maxspeed ? `LIMITĂ ${tags.maxspeed}` : tags.traffic_sign ? `INDICATOR: ${String(tags.traffic_sign).replace(/_/g, ' ')}` : 'INDICATOR';
        return {
          id: String(item.id),
          latitude: Number(item.lat),
          longitude: Number(item.lon),
          kind: isSignal ? 'SEMAFOR' : 'INDICATOR',
          label,
        } as TrafficFeature;
      }).filter((item: TrafficFeature) =>
        Number.isFinite(item.latitude) && Number.isFinite(item.longitude) &&
        points.some(point => distanceMeters(point, item) <= 65)
      );
      const routePosition = (feature: TrafficFeature) => {
        let bestIndex = 0;
        let bestDistance = Number.POSITIVE_INFINITY;
        points.forEach((point, index) => {
          const distance = distanceMeters(point, feature);
          if (distance < bestDistance) {
            bestDistance = distance;
            bestIndex = index;
          }
        });
        return bestIndex;
      };
      features.sort((a, b) => routePosition(a) - routePosition(b));
      setTrafficFeatures(features);
    } catch (error) {
      console.log('Indicatoare/semafoare OSM indisponibile:', error);
      setTrafficFeatures([]);
    }
  }

  async function calculateRoute() {
    Keyboard.dismiss();
    if (!position) {
      Alert.alert('GPS', 'Aștept poziția GPS. Verifică localizarea telefonului.');
      return;
    }
    if (!destination.trim()) {
      Alert.alert('Destinație', 'Introdu destinația din România.');
      return;
    }
    setLoading(true);
    try {
      const target = await geocodeDestination(destination.trim());
      const axleCount = Math.round(numberOrThrow(truck.axles, 'număr axe'));

      const requestBody = {
        locations: [
          {lat: position.latitude, lon: position.longitude},
          {lat: target.latitude, lon: target.longitude},
        ],
        costing: 'truck',
        costing_options: {
          truck: {
            height: Number(truck.height.replace(',', '.')),
            width: Number(truck.width.replace(',', '.')),
            length: Number(truck.length.replace(',', '.')),
            weight: Number(truck.weight.replace(',', '.')),
            axle_count: axleCount,
            use_highways: 0.8,
            use_tolls: 0.5,
            hgv_no_access_penalty: 43200,
          },
        },
        directions_options: {language: 'ro-RO'},
        units: 'kilometers',
        shape_format: 'polyline6',
      };

      const response = await fetch(VALHALLA_ROUTING_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'X-Client-Id': 'TruckNav-Romania',
        },
        body: JSON.stringify(requestBody),
      });
      const data = await response.json();
      if (!response.ok || data?.error || data?.trip?.status !== 0) {
        const detail = data?.error || data?.status_message || data?.trip?.status_message;
        throw new Error(detail || `Serviciul gratuit Valhalla a răspuns cu HTTP ${response.status}.`);
      }

      const legs = data?.trip?.legs;
      if (!Array.isArray(legs) || legs.length === 0) {
        throw new Error('Valhalla nu a găsit un traseu pentru dimensiunile camionului introduse.');
      }

      const allPoints: Coordinates[] = [];
      const instructions: string[] = [];
      const steps: RouteStep[] = [];
      legs.forEach((leg: any) => {
        const legPoints: Coordinates[] = leg.shape ? decodePolyline6(leg.shape) : [];
        allPoints.push(...legPoints);
        (leg.maneuvers || []).forEach((maneuver: any) => {
          if (maneuver.instruction) {
            const instruction = String(maneuver.instruction);
            instructions.push(instruction);
            const shapeIndex = Number(maneuver.begin_shape_index ?? maneuver.end_shape_index ?? 0);
            const coordinate = legPoints[Math.max(0, Math.min(legPoints.length - 1, shapeIndex))];
            if (coordinate) steps.push({instruction, coordinate});
          }
        });
      });
      const summary = data.trip.summary || {};
      const totalLength = Number(summary.length || 0);
      const totalDuration = Number(summary.time || 0);
      if (allPoints.length < 2) throw new Error('Valhalla a returnat un traseu fără geometrie validă.');

      const validPoints = allPoints.filter(point =>
        Number.isFinite(point.latitude) &&
        Number.isFinite(point.longitude) &&
        point.latitude >= 43 && point.latitude <= 49 &&
        point.longitude >= 19 && point.longitude <= 31
      );
      if (validPoints.length < 2) {
        throw new Error('Traseul primit nu conține coordonate valide pentru hartă.');
      }
      setRouteCoords(validPoints);
      setRouteSummary(`${totalLength.toFixed(1)} km · ${Math.round(totalDuration / 60)} min`);
      setRouteInstructions(instructions);
      setRouteSteps(steps);
      setActiveStepIndex(0);
      setRouteSpeedLimits(['Valhalla / OpenStreetMap · datele de viteză pot fi incomplete']);
      setNavigation(true);
      loadSpeedCameras(validPoints);
      loadTrafficFeatures(validPoints);
      requestAnimationFrame(() => {
        mapRef.current?.fitToCoordinates(validPoints, {
          edgePadding: {top: 80, right: 55, bottom: 240, left: 55},
          animated: true,
        });
      });
    } catch (error: any) {
      Alert.alert('Traseu indisponibil', error?.message || 'A apărut o eroare la calcularea traseului.');
    } finally {
      setLoading(false);
    }
  }

  function startTrip() {
    if (routeCoords.length < 2) {
      Alert.alert('Traseu indisponibil', 'Calculează mai întâi traseul camionului.');
      return;
    }
    if (!position) {
      Alert.alert('GPS indisponibil', 'Aștept poziția GPS înainte de pornirea cursei.');
      return;
    }
    setActiveStepIndex(0);
    setActiveTrafficIndex(0);
    lastAnnouncedTrafficId.current = null;
    announcedTrafficStage.current = 0;
    setIsDriving(true);
    setNavigation(true);
    requestAnimationFrame(() => {
      mapRef.current?.animateCamera({center: position, zoom: 17, pitch: 48, heading: gpsHeading}, {duration: 700});
    });
  }

  function exitFullScreen() {
    setIsDriving(false);
    requestAnimationFrame(() => {
      if (routeCoords.length > 1) mapRef.current?.fitToCoordinates(routeCoords, {
        edgePadding: {top: 80, right: 45, bottom: 220, left: 45}, animated: true,
      });
    });
  }

  async function saveDestination() {
    const name = destination.trim();
    if (!name) {
      Alert.alert('Destinație', 'Introdu mai întâi o destinație.');
      return;
    }
    const updated = [
      {id: `${Date.now()}`, name},
      ...savedDestinations.filter(item => item.name.toLowerCase() !== name.toLowerCase()),
    ].slice(0, 20);
    setSavedDestinations(updated);
    try {
      await AsyncStorage.setItem('saved_destinations', JSON.stringify(updated));
      Alert.alert('Salvat', 'Destinația a fost adăugată la favorite.');
    } catch (error) {
      Alert.alert('Eroare', 'Destinația nu a putut fi salvată.');
    }
  }

  async function removeSavedDestination(id: string) {
    const updated = savedDestinations.filter(item => item.id !== id);
    setSavedDestinations(updated);
    await AsyncStorage.setItem('saved_destinations', JSON.stringify(updated));
  }

  function stopNavigation() {
    setIsDriving(false);
    setNavigation(false);
    setRouteCoords([]);
    setRouteSummary('');
    setRouteInstructions([]);
    setRouteSteps([]);
    setActiveStepIndex(0);
    setTrafficFeatures([]);
    setActiveTrafficIndex(0);
    setSpeedCameras([]);
    setRouteSpeedLimits([]);
  }

  function centerGPS() {
    if (!position) {
      requestGPS();
      return;
    }
    mapRef.current?.animateToRegion({...position, latitudeDelta: 0.025, longitudeDelta: 0.025});
  }

  function updateTruck(field: keyof TruckSettings, value: string) {
    setTruck(previous => ({...previous, [field]: value}));
  }

  const truckFields: {field: keyof TruckSettings; label: string; suffix: string}[] = [
    {field: 'height', label: 'Înălțime totală', suffix: 'm'},
    {field: 'width', label: 'Lățime', suffix: 'm'},
    {field: 'length', label: 'Lungime totală', suffix: 'm'},
    {field: 'weight', label: 'Greutate totală încărcat', suffix: 'tone'},
    {field: 'axles', label: 'Număr axe', suffix: 'axe'},
  ];

  return (
    <View style={styles.container}>
      <StatusBar hidden={isDriving} />
      {!isDriving && <View style={styles.header}>
        <Text style={styles.headerTitle}>TRUCK NAV ROMÂNIA</Text>
        <View style={{flexDirection: 'row', gap: 7}}>
          <TouchableOpacity style={styles.settingsButton} onPress={() => {setShowDrivingTimes(!showDrivingTimes); setShowSettings(false);}}>
            <Text style={styles.buttonText}>⏱ TIMPI</Text>
          </TouchableOpacity>
          {!showDrivingTimes && <TouchableOpacity style={styles.settingsButton} onPress={() => setShowSettings(!showSettings)}>
            <Text style={styles.buttonText}>⚙ SETĂRI</Text>
          </TouchableOpacity>}
        </View>
      </View>}

      {showDrivingTimes ? (
        <DrivingTimes onBack={() => setShowDrivingTimes(false)} gpsSpeedKmh={gpsSpeedKmh} gpsTimestamp={gpsTimestamp} />
      ) : showSettings ? (
        <ScrollView style={styles.settings} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionTitle}>DATE CAMION · RUTARE GRATUITĂ VALHALLA</Text>
          <Text style={styles.helpText}>Fără cheie API și fără card. Traseele folosesc datele OpenStreetMap; restricțiile pot fi incomplete și trebuie verificate cu indicatoarele rutiere.</Text>
          <TouchableOpacity style={[styles.voiceButton, voiceEnabled ? styles.voiceOn : styles.voiceOff]} onPress={toggleVoiceAnnouncements}>
            <Text style={styles.buttonText}>🔊 ANUNȚURI VOCALE: {voiceEnabled ? 'PORNITE' : 'OPRITE'}</Text>
          </TouchableOpacity>
          <Text style={styles.helpText}>Vocea anunță semaforul, STOP, Cedează trecerea și limitele de viteză, de regulă de la aproximativ 300 m și repetă avertizarea la 80 m. Disponibilitatea indicatoarelor depinde de datele OpenStreetMap.</Text>
          {truckFields.map(({field, label, suffix}) => (
            <View key={field}>
              <Text style={styles.label}>{label} ({suffix})</Text>
              <TextInput
                style={styles.input}
                value={truck[field]}
                onChangeText={value => updateTruck(field, value)}
                keyboardType="decimal-pad"
              />
            </View>
          ))}
          <TouchableOpacity style={styles.greenButton} onPress={saveSettings}>
            <Text style={styles.buttonText}>SALVEAZĂ SETĂRILE</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.redButton} onPress={() => setShowSettings(false)}>
            <Text style={styles.buttonText}>ÎNAPOI LA HARTĂ</Text>
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <>
          {!isDriving && <View style={styles.searchPanel}>
            <TextInput
              style={styles.destinationInput}
              placeholder="Destinație în România..."
              placeholderTextColor="#888"
              value={destination}
              onChangeText={setDestination}
              onSubmitEditing={calculateRoute}
              returnKeyType="search"
            />
            <TouchableOpacity style={styles.searchButton} onPress={calculateRoute} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>TRASEU</Text>}
            </TouchableOpacity>
          </View>}

          {!isDriving && savedDestinations.length > 0 && (
            <ScrollView horizontal style={styles.favorites} keyboardShouldPersistTaps="handled">
              {savedDestinations.map(item => (
                <View key={item.id} style={styles.favoriteItem}>
                  <TouchableOpacity onPress={() => setDestination(item.name)}>
                    <Text style={styles.favoriteText}>{item.name}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => removeSavedDestination(item.id)}>
                    <Text style={styles.favoriteRemove}> × </Text>
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          )}

          <MapView
            ref={mapRef}
            style={isDriving ? styles.mapFullScreen : styles.map}
            mapType="none"
            initialRegion={INITIAL_REGION}
            onMapReady={() => setMapReady(true)}
            showsUserLocation={false}
            showsMyLocationButton={false}
            loadingEnabled={true}
          >
            <UrlTile
              urlTemplate={OSM_TILE_URL}
              maximumZ={19}
              tileSize={256}
            />
            {position && (
              <Marker.Animated coordinate={truckAnimatedCoordinate} title="CAMIONUL MEU · POZIȚIE GPS" description="Poziția actuală a camionului · aliniată pe traseu" anchor={{x: 0.5, y: 0.5}} zIndex={1000}>
                <View style={[styles.truckMarker, {transform: [{rotate: `${snapToRoute(position, routeCoords)?.heading ?? gpsHeading}deg`}]}]}>
                  <Text style={styles.truckMarkerText}>🚛</Text>
                </View>
              </Marker.Animated>
            )}
            {routeCoords.length > 1 && (
              <>
                <Polyline
                  coordinates={routeCoords}
                  strokeWidth={11}
                  strokeColor="#FFFFFF"
                  zIndex={10}
                  lineCap="round"
                  lineJoin="round"
                />
                <Polyline
                  coordinates={routeCoords}
                  strokeWidth={7}
                  strokeColor="#0066FF"
                  zIndex={11}
                  lineCap="round"
                  lineJoin="round"
                />
                <Marker
                  coordinate={routeCoords[routeCoords.length - 1]}
                  title="Destinație"
                  pinColor="green"
                  zIndex={12}
                />
              </>
            )}
            {isDriving && trafficFeatures[activeTrafficIndex] && (
              <Marker coordinate={{latitude: trafficFeatures[activeTrafficIndex].latitude, longitude: trafficFeatures[activeTrafficIndex].longitude}} title={trafficFeatures[activeTrafficIndex].label} description="Date OpenStreetMap · pot fi incomplete" pinColor={trafficFeatures[activeTrafficIndex].kind === 'SEMAFOR' ? 'orange' : 'yellow'} />
            )}
            {speedCameras.map(camera => (
              <Marker key={camera.id} coordinate={{latitude: camera.latitude, longitude: camera.longitude}} title="Cameră radar fixă (OpenStreetMap)" description={camera.maxspeed ? `Limită mapată: ${camera.maxspeed}` : 'Limită de viteză neprecizată'} pinColor="red" />
            ))}
          </MapView>

          {!isDriving && <View style={styles.attribution}>
            <Text style={styles.attributionText}>© OpenStreetMap contributors</Text>
          </View>}
          <View style={[styles.gpsButtonContainer, isDriving && styles.gpsButtonDriving]}>
            <TouchableOpacity style={styles.gpsButton} onPress={centerGPS}>
              <Text style={styles.gpsText}>◎ GPS</Text>
            </TouchableOpacity>
          </View>

          {isDriving && <View style={styles.navigationTop}>
            <Text style={styles.navigationLabel}>NAVIGARE ACTIVĂ · CAMION</Text>
            <Text style={styles.navigationInstruction}>{routeSteps[activeStepIndex]?.instruction || routeInstructions[0] || 'Urmează traseul albastru'}</Text>
            <Text style={styles.navigationMeta}>{routeSummary} · GPS activ</Text>
            {trafficFeatures[activeTrafficIndex] && <View style={styles.trafficAlert}>
              <Text style={styles.trafficAlertTitle}>{trafficFeatures[activeTrafficIndex].kind === 'SEMAFOR' ? '🚦 SEMAFOR ÎN FAȚĂ' : '⚠ INDICATOR ÎN FAȚĂ'}</Text>
              <Text style={styles.trafficAlertText}>{trafficFeatures[activeTrafficIndex].label} · {Math.max(0, Math.round(distanceMeters(position || trafficFeatures[activeTrafficIndex], trafficFeatures[activeTrafficIndex])))} m</Text>
            </View>}
            <TouchableOpacity style={styles.previewButton} onPress={exitFullScreen}>
              <Text style={styles.buttonText}>IEȘIRE DIN ECRAN COMPLET</Text>
            </TouchableOpacity>
          </View>}

          {isDriving && <TouchableOpacity style={styles.stopTripButton} onPress={stopNavigation}>
            <Text style={styles.buttonText}>OPREȘTE CURSA</Text>
          </TouchableOpacity>}

          {!isDriving && <View style={styles.bottomPanel}>
            <Text style={styles.status}>{navigation ? 'TRASEU CAMION CALCULAT' : 'HARTĂ OSM · GPS'}</Text>
            <Text style={styles.truckInfo}>
              CAMION: {truck.height} m / {truck.width} m / {truck.length} m
              {'\n'}GREUTATE: {truck.weight} t | AXE: {truck.axles}
            </Text>
            {navigation && <Text style={styles.routeSummary}>{routeSummary}</Text>}
            {navigation && routeSpeedLimits.length > 0 && (
              <Text style={styles.speedInfo}>{routeSpeedLimits[0]}</Text>
            )}
            {navigation && <Text style={styles.cameraInfo}>RADARE FIXE OSM ÎN ZONA TRASEULUI: {speedCameras.length} · date comunitare, pot fi incomplete</Text>}
            <Text style={styles.vignetteInfo}>ROVINIETĂ: verifică valabilitatea înainte de plecare. Aplicația nu verifică automat plata.</Text>
            <View style={styles.actionRow}>
              <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={saveDestination}>
                <Text style={styles.buttonText}>☆ SALVEAZĂ</Text>
              </TouchableOpacity>
              {navigation ? (
                <TouchableOpacity style={[styles.blueButton, styles.halfButton]} onPress={startTrip}>
                  <Text style={styles.buttonText}>▶ START CURSĂ</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={calculateRoute} disabled={loading}>
                  <Text style={styles.buttonText}>CALCULEAZĂ</Text>
                </TouchableOpacity>
              )}
            </View>
            {navigation && routeInstructions.length > 0 && (
              <Text numberOfLines={2} style={styles.instructionText}>{routeSteps[activeStepIndex]?.instruction || routeInstructions[0]}</Text>
            )}
          </View>}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#101820'},
  header: {height: 58, backgroundColor: '#142B40', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12},
  headerTitle: {color: '#fff', fontSize: 17, fontWeight: 'bold'},
  settingsButton: {backgroundColor: '#34495e', padding: 10, borderRadius: 7},
  buttonText: {color: '#fff', fontWeight: 'bold', textAlign: 'center'},
  searchPanel: {flexDirection: 'row', padding: 9, backgroundColor: '#203448'},
  destinationInput: {flex: 1, backgroundColor: '#fff', color: '#111', borderRadius: 7, paddingHorizontal: 12, height: 47},
  searchButton: {backgroundColor: '#1674C5', marginLeft: 7, paddingHorizontal: 15, justifyContent: 'center', borderRadius: 7},
  favorites: {maxHeight: 44, backgroundColor: '#172C3E', paddingHorizontal: 6},
  favoriteItem: {flexDirection: 'row', alignItems: 'center', backgroundColor: '#31485C', borderRadius: 16, margin: 5, paddingLeft: 10},
  favoriteText: {color: '#fff', fontSize: 12},
  favoriteRemove: {color: '#ffaaaa', fontSize: 18, paddingHorizontal: 5},
  map: {flex: 1},
  mapFullScreen: {flex: 1, width: '100%'},
  truckMarker: {backgroundColor: '#FFFFFF', borderColor: '#075BFF', borderWidth: 2, borderRadius: 22, width: 46, height: 46, alignItems: 'center', justifyContent: 'center', elevation: 8},
  truckMarkerText: {fontSize: 27},
  attribution: {position: 'absolute', left: 7, bottom: 166, backgroundColor: 'rgba(255,255,255,0.8)', paddingHorizontal: 5, paddingVertical: 2, borderRadius: 3},
  attributionText: {fontSize: 9, color: '#222'},
  gpsButtonContainer: {position: 'absolute', right: 14, top: 125},
  gpsButtonDriving: {top: 18},
  navigationTop: {position: 'absolute', top: 12, left: 12, right: 68, backgroundColor: 'rgba(20,43,64,0.96)', padding: 12, borderRadius: 12, elevation: 8},
  navigationLabel: {color: '#43D17D', fontWeight: 'bold', fontSize: 11, marginBottom: 5},
  navigationInstruction: {color: '#fff', fontSize: 17, fontWeight: 'bold', lineHeight: 23},
  navigationMeta: {color: '#8fd4ff', fontSize: 12, marginTop: 6},
  trafficAlert: {backgroundColor: '#FFF1C2', padding: 8, borderRadius: 8, marginTop: 8},
  voiceButton: {padding: 13, borderRadius: 8, marginVertical: 8},
  voiceOn: {backgroundColor: '#16864A'},
  voiceOff: {backgroundColor: '#7A3434'},
  trafficAlertTitle: {color: '#7A3E00', fontSize: 12, fontWeight: 'bold'},
  trafficAlertText: {color: '#4B3515', fontSize: 12, marginTop: 3},
  previewButton: {alignSelf: 'flex-start', backgroundColor: '#34495e', padding: 8, borderRadius: 7, marginTop: 9},
  stopTripButton: {position: 'absolute', bottom: 22, left: 18, right: 18, backgroundColor: '#B83232', padding: 16, borderRadius: 12, elevation: 8},
  blueButton: {backgroundColor: '#1674C5', padding: 12, borderRadius: 8, marginTop: 6},
  gpsButton: {backgroundColor: '#fff', padding: 13, borderRadius: 30, elevation: 5},
  gpsText: {color: '#1674C5', fontWeight: 'bold', fontSize: 16},
  bottomPanel: {backgroundColor: '#142B40', padding: 10},
  status: {color: '#43D17D', fontWeight: 'bold', fontSize: 15, textAlign: 'center'},
  truckInfo: {color: '#fff', fontSize: 11, textAlign: 'center', marginVertical: 5, lineHeight: 16},
  routeSummary: {color: '#8fd4ff', textAlign: 'center', fontWeight: 'bold', marginBottom: 4},
  actionRow: {flexDirection: 'row', gap: 8},
  halfButton: {flex: 1},
  greenButton: {backgroundColor: '#16864A', padding: 12, borderRadius: 8, marginTop: 6},
  redButton: {backgroundColor: '#B83232', padding: 12, borderRadius: 8, marginTop: 6},
  settings: {padding: 15},
  sectionTitle: {color: '#43D17D', fontWeight: 'bold', fontSize: 16, marginTop: 15, marginBottom: 10},
  helpText: {color: '#d5e0e8', fontSize: 12, lineHeight: 18, marginBottom: 10},
  label: {color: '#fff', marginBottom: 5},
  input: {backgroundColor: '#fff', color: '#111', borderRadius: 7, paddingHorizontal: 12, marginBottom: 10, height: 46},
  instructionText: {color: '#fff', fontSize: 12, marginTop: 6, textAlign: 'center'},
  speedInfo: {color: '#ffe08a', fontSize: 10, textAlign: 'center', marginTop: 4},
  cameraInfo: {color: '#ffaaaa', fontSize: 10, textAlign: 'center', marginTop: 3},
  vignetteInfo: {color: '#d5e0e8', fontSize: 10, textAlign: 'center', marginTop: 4},
});
