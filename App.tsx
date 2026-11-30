import React, {useEffect, useRef, useState} from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, AppState,
  Alert, ScrollView, Keyboard, Linking, ActivityIndicator,
  PermissionsAndroid, Platform, NativeModules
} from 'react-native';
import {WebView} from 'react-native-webview';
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
type RoadFeature = {id: string; latitude: number; longitude: number; kind: string; label: string; icon: string};
type RouteOption = {id: string; name: string; coords: Coordinates[]; summary: string; instructions: string[]};

const INITIAL_REGION = {
  latitude: 44.4268,
  longitude: 26.1025,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};
const VALHALLA_ROUTING_URL = 'https://valhalla1.openstreetmap.de/route';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const OFF_ROUTE_THRESHOLD_METERS = 100;
const OFF_ROUTE_CONFIRMATIONS = 2;
const REROUTE_COOLDOWN_MS = 15000;

const MAP_HTML = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#map{height:100%;width:100%;margin:0;padding:0;background:#e8edf0}.leaflet-control-attribution{font-size:9px}.truck-icon{font-size:30px;text-align:center;line-height:38px;text-shadow:0 1px 3px #fff}.dest-icon{font-size:28px;text-align:center;line-height:34px}.camera-icon{font-size:20px;text-align:center;line-height:26px}.road-feature{font-size:25px;text-align:center;line-height:32px;background:#fff;border:2px solid #263238;border-radius:50%;width:32px;height:32px;box-shadow:0 1px 5px #555}.signal-feature{font-size:23px;text-align:center;line-height:32px;background:#fff;border:2px solid #263238;border-radius:8px;width:34px;height:34px;box-shadow:0 1px 5px #555}</style>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"><\/script></head>
<body><div id="map"></div><script>
var map=L.map('map',{zoomControl:true}).setView([44.4268,26.1025],7);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
var layers=L.layerGroup().addTo(map);
window.updateTruckMap=function(data){
 layers.clearLayers();
 if(data.position){
  L.marker([data.position.latitude,data.position.longitude],{icon:L.divIcon({className:'truck-icon',html:'🚛',iconSize:[40,40],iconAnchor:[20,20]})}).addTo(layers).bindPopup('CAMIONUL MEU · POZIȚIE GPS');
 }
 (data.roadFeatures||[]).forEach(function(f){
  var cls=f.kind==='semafor'?'signal-feature':'road-feature';
  L.marker([f.latitude,f.longitude],{icon:L.divIcon({className:cls,html:f.icon,iconSize:[36,36],iconAnchor:[18,18]})}).addTo(layers).bindPopup('<b>'+f.label+'</b><br>OpenStreetMap · date comunitare');
 });
 (data.cameras||[]).forEach(function(c){
  L.marker([c.latitude,c.longitude],{icon:L.divIcon({className:'camera-icon',html:'📷',iconSize:[28,28],iconAnchor:[14,14]})}).addTo(layers).bindPopup('Cameră radar fixă OSM'+(c.maxspeed?' · Limită: '+c.maxspeed:''));
 });
 (data.alternatives||[]).forEach(function(route,index){
  if(!route||route.length<2)return;
  L.polyline(route.map(function(p){return [p.latitude,p.longitude]}),{color:index===data.selectedIndex?'#0666ff':'#8b9299',weight:index===data.selectedIndex?6:4,opacity:index===data.selectedIndex?1:.75,dashArray:index===data.selectedIndex?null:'8 9'}).addTo(layers);
 });
 if(data.route&&data.route.length>1){
  var line=L.polyline(data.route.map(function(p){return [p.latitude,p.longitude]}),{color:'#fff',weight:10,opacity:.01}).addTo(layers);
  var end=data.route[data.route.length-1];
  L.marker([end.latitude,end.longitude],{icon:L.divIcon({className:'dest-icon',html:'📍',iconSize:[34,34],iconAnchor:[17,30]})}).addTo(layers).bindPopup('Destinație');
  map.fitBounds(line.getBounds(),{padding:[35,35],maxZoom:15});
 }else if(data.position){map.setView([data.position.latitude,data.position.longitude],15);}
};
window.centerTruck=function(lat,lon){map.setView([lat,lon],16);};
<\/script></body></html>`;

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

function distanceToRouteMeters(point: Coordinates, route: Coordinates[]): number {
  if (route.length < 2) return Number.POSITIVE_INFINITY;
  const latRad = point.latitude * Math.PI / 180;
  const metersPerLat = 111320;
  const metersPerLon = 111320 * Math.max(0.01, Math.cos(latRad));
  let minimum = Number.POSITIVE_INFINITY;

  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const ax = (a.longitude - point.longitude) * metersPerLon;
    const ay = (a.latitude - point.latitude) * metersPerLat;
    const bx = (b.longitude - point.longitude) * metersPerLon;
    const by = (b.latitude - point.latitude) * metersPerLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
    const distance = Math.sqrt((ax + t * dx) ** 2 + (ay + t * dy) ** 2);
    if (distance < minimum) minimum = distance;
  }
  return minimum;
}

function numberOrThrow(value: string, label: string): number {
  const parsed = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Verifică valoarea pentru ${label}.`);
  }
  return parsed;
}

export default function App() {
  const mapRef = useRef<WebView>(null);
  const watchRef = useRef<number | null>(null);
  const routeCoordsRef = useRef<Coordinates[]>([]);
  const destinationCoordsRef = useRef<Coordinates | null>(null);
  const navigationRef = useRef(false);
  const reroutingRef = useRef(false);
  const offRouteCountRef = useRef(0);
  const lastRerouteAtRef = useRef(0);
  const lastBackgroundRerouteRef = useRef(0);
  const lastBackgroundRouteJsonRef = useRef('');

  const [position, setPosition] = useState<Coordinates | null>(null);
  const [gpsSpeedKmh, setGpsSpeedKmh] = useState<number | null>(null);
  const [gpsTimestamp, setGpsTimestamp] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [destination, setDestination] = useState('');
  const [routeCoords, setRouteCoords] = useState<Coordinates[]>([]);
  const [routeOptions, setRouteOptions] = useState<RouteOption[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [previewTarget, setPreviewTarget] = useState<Coordinates | null>(null);
  const [loading, setLoading] = useState(false);
  const [navigation, setNavigation] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showDrivingTimes, setShowDrivingTimes] = useState(false);
  const [routeSummary, setRouteSummary] = useState('');
  const [routeInstructions, setRouteInstructions] = useState<string[]>([]);
  const [speedCameras, setSpeedCameras] = useState<SpeedCamera[]>([]);
  const [roadFeatures, setRoadFeatures] = useState<RoadFeature[]>([]);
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
    requestGPS();
    restoreBackgroundNavigation();
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') restoreBackgroundNavigation();
    });
    const syncTimer = setInterval(() => {
      if (AppState.currentState === 'active') restoreBackgroundNavigation();
    }, 4000);
    return () => {
      appStateSub.remove();
      clearInterval(syncTimer);
      if (watchRef.current !== null) Geolocation.clearWatch(watchRef.current);
    };
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    const payload = {
      position,
      route: routeCoords,
      alternatives: routeOptions.map(option => option.coords),
      selectedIndex: selectedRouteIndex,
      cameras: speedCameras,
      roadFeatures,
    };
    const script = 'window.updateTruckMap(' + JSON.stringify(payload).replace(/</g, '\\u003c') + '); true;';
    mapRef.current?.injectJavaScript(script);
  }, [mapReady, position, routeCoords, routeOptions, selectedRouteIndex, speedCameras, roadFeatures]);

  async function restoreBackgroundNavigation() {
    try {
      const state = await NativeModules.DrivingTracking?.getNavigationRoute?.();
      if (!state || !state.active) return;
      const routeJson = String(state.routeJson || '[]');
      const rerouteAt = Number(state.rerouteAt || 0);
      if (routeJson === lastBackgroundRouteJsonRef.current && rerouteAt <= lastBackgroundRerouteRef.current) return;
      const coords = JSON.parse(routeJson) as Coordinates[];
      if (!Array.isArray(coords) || coords.length < 2) return;
      const target = {latitude: Number(state.targetLat), longitude: Number(state.targetLon)};
      if (!Number.isFinite(target.latitude) || !Number.isFinite(target.longitude) || target.latitude === 0 && target.longitude === 0) return;
      routeCoordsRef.current = coords;
      destinationCoordsRef.current = target;
      navigationRef.current = true;
      lastBackgroundRouteJsonRef.current = routeJson;
      setRouteCoords(coords);
      setRouteSummary(state.summary || 'Traseu activ');
      let instructions: string[] = [];
      try { instructions = JSON.parse(state.instructions || '[]'); } catch {}
      setRouteInstructions(instructions);
      setPreviewTarget(target);
      setRouteOptions([{id:'background-route',name:'Ruta activă',coords,summary:state.summary || 'Traseu activ',instructions}]);
      setSelectedRouteIndex(0);
      setNavigation(true);
      if (rerouteAt > 0) lastBackgroundRerouteRef.current = rerouteAt;
    } catch (error) {
      console.log('Restaurare navigație GPS:', error);
    }
  }

  async function loadSettings() {
    try {
      const [savedTruck, savedPlaces] = await Promise.all([
        AsyncStorage.getItem('truck_settings'),
        AsyncStorage.getItem('saved_destinations'),
      ]);
      await AsyncStorage.removeItem('here_api_key');
      if (savedTruck) setTruck({...truck, ...JSON.parse(savedTruck)});
      if (savedPlaces) setSavedDestinations(JSON.parse(savedPlaces));
    } catch (error) {
      console.log('Eroare la încărcarea setărilor:', error);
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

  function checkForOffRoute(coords: Coordinates, accuracy?: number | null) {
    if (!navigationRef.current || reroutingRef.current || routeCoordsRef.current.length < 2) return;
    if (accuracy != null && accuracy > 50) return;

    const distance = distanceToRouteMeters(coords, routeCoordsRef.current);
    if (distance <= OFF_ROUTE_THRESHOLD_METERS) {
      offRouteCountRef.current = 0;
      return;
    }

    offRouteCountRef.current += 1;
    const now = Date.now();
    if (
      offRouteCountRef.current < OFF_ROUTE_CONFIRMATIONS ||
      now - lastRerouteAtRef.current < REROUTE_COOLDOWN_MS ||
      !destinationCoordsRef.current
    ) return;

    offRouteCountRef.current = 0;
    lastRerouteAtRef.current = now;
    reroutingRef.current = true;
    calculateRoute(coords, destinationCoordsRef.current, true)
      .finally(() => { reroutingRef.current = false; });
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

    try {
      await NativeModules.DrivingTracking?.start();
    } catch (trackingError) {
      console.log('Serviciul GPS în fundal nu a pornit:', trackingError);
    }

    Geolocation.getCurrentPosition(
      location => {
        const coords = {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        };
        setPosition(coords);
        setGpsSpeedKmh(location.coords.speed != null && location.coords.speed >= 0 ? location.coords.speed * 3.6 : 0);
        setGpsTimestamp(Date.now());
      },
      error => {
        console.log('GPS current position:', error);
        Alert.alert('Poziție camion indisponibilă', 'Activează Localizarea/GPS în telefon și permite accesul TruckNav la locație. Apoi apasă din nou butonul GPS.');
      },
      {enableHighAccuracy: true, timeout: 30000, maximumAge: 0},
    );

    watchRef.current = Geolocation.watchPosition(
      location => {
        const coords = {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        };
        setPosition(coords);
        setGpsSpeedKmh(location.coords.speed != null && location.coords.speed >= 0 ? location.coords.speed * 3.6 : 0);
        setGpsTimestamp(Date.now());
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

  function isNearRoute(feature: Coordinates, points: Coordinates[], maxMeters = 100): boolean {
    const samples = points.filter((_, index) => index % 4 === 0);
    const cosLat = Math.cos(feature.latitude * Math.PI / 180);
    return samples.some(point => {
      const dy = (point.latitude - feature.latitude) * 111320;
      const dx = (point.longitude - feature.longitude) * 111320 * cosLat;
      return Math.sqrt(dx * dx + dy * dy) <= maxMeters;
    });
  }

  async function loadSpeedCameras(points: Coordinates[]) {
    setSpeedCameras([]);
    setRoadFeatures([]);
    if (points.length < 2) return;
    const latitudes = points.map(point => point.latitude);
    const longitudes = points.map(point => point.longitude);
    const south = Math.max(43.3, Math.min(...latitudes) - 0.01);
    const north = Math.min(48.4, Math.max(...latitudes) + 0.01);
    const west = Math.max(20.2, Math.min(...longitudes) - 0.01);
    const east = Math.min(29.9, Math.max(...longitudes) + 0.01);
    if (south >= north || west >= east) return;
    const box = `(${south},${west},${north},${east})`;
    const query = `[out:json][timeout:25];(node[highway=speed_camera]${box};node[highway=traffic_signals]${box};node[highway=stop]${box};node[highway=give_way]${box};node[traffic_sign]${box};node[maxspeed]${box};);out body;`;
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
      const data = await response.json();
      const elements = (data.elements || []).filter((item: any) =>
        Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lon)) &&
        isNearRoute({latitude:Number(item.lat),longitude:Number(item.lon)}, points)
      );
      const cameras: SpeedCamera[] = elements.filter((item: any) => item.tags?.highway === 'speed_camera').map((item: any) => ({
        id: String(item.id), latitude: Number(item.lat), longitude: Number(item.lon),
        maxspeed: item.tags?.maxspeed ? String(item.tags.maxspeed) : undefined,
      }));
      const features: RoadFeature[] = elements.filter((item: any) => item.tags?.highway !== 'speed_camera').map((item: any) => {
        const tags = item.tags || {};
        let kind = 'indicator', icon = '⚠️', label = 'Indicator rutier';
        if (tags.highway === 'traffic_signals') { kind = 'semafor'; icon = '🚦'; label = 'Semafor'; }
        else if (tags.highway === 'stop') { icon = '🛑'; label = 'STOP'; }
        else if (tags.highway === 'give_way') { icon = '🔻'; label = 'Cedează trecerea'; }
        else if (tags.maxspeed) { icon = '🔴'; label = 'Limită de viteză: ' + tags.maxspeed; }
        else if (tags.traffic_sign) {
          const sign = String(tags.traffic_sign);
          if (/no_entry|access|prohibited/i.test(sign)) icon = '⛔';
          else if (/speed|maximum_speed/i.test(sign)) icon = '🔴';
          else if (/yield|give_way/i.test(sign)) icon = '🔻';
          else if (/stop/i.test(sign)) icon = '🛑';
          label = 'Indicator: ' + sign;
        }
        return {id:String(item.id),latitude:Number(item.lat),longitude:Number(item.lon),kind,label,icon};
      });
      setSpeedCameras(cameras);
      setRoadFeatures(features);
    } catch (error) {
      console.log('Indicatoare/semafoare OSM indisponibile:', error);
      setSpeedCameras([]);
      setRoadFeatures([]);
    }
  }

  async function calculateRoute(startPosition?: Coordinates, fixedTarget?: Coordinates, automatic = false) {
    if (!automatic) Keyboard.dismiss();
    const routeStart = startPosition || position;
    if (!routeStart) {
      if (!automatic) Alert.alert('GPS', 'Aștept poziția GPS. Verifică localizarea telefonului.');
      return;
    }
    if (!fixedTarget && !destination.trim()) {
      if (!automatic) Alert.alert('Destinație', 'Introdu destinația din România.');
      return;
    }
    if (!automatic) setLoading(true);
    try {
      const target = fixedTarget || await geocodeDestination(destination.trim());
      const axleCount = Math.round(numberOrThrow(truck.axles, 'număr axe'));

      const requestBody = {
        locations: [
          {lat: routeStart.latitude, lon: routeStart.longitude},
          {lat: target.latitude, lon: target.longitude},
        ],
        alternates: 2,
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

      const candidateTrips = [data.trip, ...(Array.isArray(data.alternates) ? data.alternates.map((item: any) => item.trip || item) : [])];
      if (candidateTrips.length < 3) {
        const routeVariants = [
          {use_tolls: 0.0, use_highways: 0.8},
          {use_tolls: 0.5, use_highways: 0.2},
        ];
        for (const variant of routeVariants) {
          if (candidateTrips.length >= 3) break;
          try {
            const variantBody: any = JSON.parse(JSON.stringify(requestBody));
            variantBody.costing_options.truck.use_tolls = variant.use_tolls;
            variantBody.costing_options.truck.use_highways = variant.use_highways;
            const variantResponse = await fetch(VALHALLA_ROUTING_URL, {
              method: 'POST',
              headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
              body: JSON.stringify(variantBody),
            });
            if (!variantResponse.ok) continue;
            const variantData = await variantResponse.json();
            const variantTrip = variantData?.trip;
            if (!variantTrip || variantTrip.status !== 0 || !Array.isArray(variantTrip.legs)) continue;
            const signature = variantTrip.legs.map((leg: any) => leg.shape || '').join('|');
            const duplicate = candidateTrips.some((existing: any) =>
              (existing?.legs || []).map((leg: any) => leg.shape || '').join('|') === signature
            );
            if (!duplicate) candidateTrips.push(variantTrip);
          } catch (variantError) {
            console.log('Variantă alternativă indisponibilă:', variantError);
          }
        }
      }
      const options: RouteOption[] = candidateTrips.slice(0, 3).map((trip: any, index: number) => {
        const legs = trip?.legs;
        if (!Array.isArray(legs) || legs.length === 0) return null;
        const points: Coordinates[] = [];
        const instructions: string[] = [];
        legs.forEach((leg: any) => {
          if (leg.shape) points.push(...decodePolyline6(leg.shape));
          (leg.maneuvers || []).forEach((maneuver: any) => {
            if (maneuver.instruction) instructions.push(String(maneuver.instruction));
          });
        });
        const validPoints = points.filter(point => Number.isFinite(point.latitude) && Number.isFinite(point.longitude) && point.latitude >= 43 && point.latitude <= 49 && point.longitude >= 19 && point.longitude <= 31);
        if (validPoints.length < 2) return null;
        const summary = trip.summary || {};
        return {id: 'route-' + (index + 1), name: 'Ruta ' + (index + 1), coords: validPoints, summary: Number(summary.length || 0).toFixed(1) + ' km · ' + Math.round(Number(summary.time || 0) / 60) + ' min', instructions};
      }).filter(Boolean) as RouteOption[];
      if (!options.length) throw new Error('Valhalla nu a returnat niciun traseu valid pentru camion.');
      const chosen = options[0];
      setRouteOptions(options);
      setSelectedRouteIndex(0);
      setPreviewTarget(target);
      setRouteCoords(chosen.coords);
      setRouteSummary(chosen.summary);
      setRouteInstructions(chosen.instructions);
      destinationCoordsRef.current = target;
      offRouteCountRef.current = 0;
      if (automatic) {
        routeCoordsRef.current = chosen.coords;
        navigationRef.current = true;
        setNavigation(true);
        setRouteSpeedLimits(['Traseu recalculat automat · OpenStreetMap / Valhalla']);
        loadSpeedCameras(chosen.coords);
      } else {
        navigationRef.current = false;
        routeCoordsRef.current = [];
        setNavigation(false);
        setRouteSpeedLimits(['Alege una dintre rute, apoi apasă PORNEȘTE NAVIGAȚIA']);
        setSpeedCameras([]);
        setRoadFeatures([]);
      }
    } catch (error: any) {
      if (!automatic) {
        Alert.alert('Traseu indisponibil', error?.message || 'A apărut o eroare la calcularea traseului.');
      } else {
        console.log('Recalculare automată eșuată:', error?.message || error);
      }
    } finally {
      if (!automatic) setLoading(false);
    }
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

  function selectRoute(index: number) {
    const option = routeOptions[index];
    if (!option) return;
    setSelectedRouteIndex(index);
    setRouteCoords(option.coords);
    setRouteSummary(option.summary);
    setRouteInstructions(option.instructions);
    if (navigation) {
      lastBackgroundRouteJsonRef.current = JSON.stringify(option.coords);
      routeCoordsRef.current = option.coords;
      loadSpeedCameras(option.coords);
      if (previewTarget) NativeModules.DrivingTracking?.setNavigationRoute?.(JSON.stringify(option.coords), previewTarget.latitude, previewTarget.longitude, JSON.stringify(truck));
    }
  }

  async function startNavigation() {
    const option = routeOptions[selectedRouteIndex];
    if (!option || !previewTarget) {
      Alert.alert('Traseu', 'Calculează mai întâi rutele și alege una.');
      return;
    }
    routeCoordsRef.current = option.coords;
    lastBackgroundRouteJsonRef.current = JSON.stringify(option.coords);
    destinationCoordsRef.current = previewTarget;
    navigationRef.current = true;
    offRouteCountRef.current = 0;
    setNavigation(true);
    setRouteSpeedLimits(['Navigație activă · recalculare automată la abatere']);
    loadSpeedCameras(option.coords);
    try {
      await NativeModules.DrivingTracking?.setNavigationRoute?.(JSON.stringify(option.coords), previewTarget.latitude, previewTarget.longitude, JSON.stringify(truck));
      await NativeModules.DrivingTracking?.start?.();
    } catch (error) {
      console.log('Nu am putut sincroniza ruta cu serviciul GPS:', error);
    }
  }

  function stopNavigation() {
    navigationRef.current = false;
    NativeModules.DrivingTracking?.clearNavigationRoute?.();
    routeCoordsRef.current = [];
    destinationCoordsRef.current = null;
    offRouteCountRef.current = 0;
    reroutingRef.current = false;
    setNavigation(false);
    setRouteCoords([]);
    setRouteOptions([]);
    setSelectedRouteIndex(0);
    setPreviewTarget(null);
    setRouteSummary('');
    setRouteInstructions([]);
    setSpeedCameras([]);
    setRouteSpeedLimits([]);
  }

  function centerGPS() {
    if (!position) {
      requestGPS();
      return;
    }
    mapRef.current?.injectJavaScript('window.centerTruck(' + position.latitude + ',' + position.longitude + '); true;');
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
      <View style={styles.header}>
        <Text style={styles.headerTitle}>TRUCK NAV ROMÂNIA</Text>
        <View style={{flexDirection: 'row', gap: 7}}>
          <TouchableOpacity style={styles.settingsButton} onPress={() => {setShowDrivingTimes(!showDrivingTimes); setShowSettings(false);}}>
            <Text style={styles.buttonText}>⏱ TIMPI</Text>
          </TouchableOpacity>
          {!showDrivingTimes && <TouchableOpacity style={styles.settingsButton} onPress={() => setShowSettings(!showSettings)}>
            <Text style={styles.buttonText}>⚙ SETĂRI</Text>
          </TouchableOpacity>}
        </View>
      </View>

      {showDrivingTimes ? (
        <DrivingTimes onBack={() => setShowDrivingTimes(false)} gpsSpeedKmh={gpsSpeedKmh} gpsTimestamp={gpsTimestamp} />
      ) : showSettings ? (
        <ScrollView style={styles.settings} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionTitle}>DATE CAMION · RUTARE GRATUITĂ VALHALLA</Text>
          <Text style={styles.helpText}>Fără cheie API și fără card. Traseele folosesc datele OpenStreetMap; restricțiile pot fi incomplete și trebuie verificate cu indicatoarele rutiere.</Text>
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
          <View style={styles.searchPanel}>
            <TextInput
              style={styles.destinationInput}
              placeholder="Destinație în România..."
              placeholderTextColor="#888"
              value={destination}
              onChangeText={setDestination}
              onSubmitEditing={() => calculateRoute()}
              returnKeyType="search"
            />
            <TouchableOpacity style={styles.searchButton} onPress={calculateRoute} disabled={loading}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>TRASEU</Text>}
            </TouchableOpacity>
          </View>

          {savedDestinations.length > 0 && (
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

          {routeOptions.length > 0 && (
            <View style={styles.routeChoices}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {routeOptions.map((option, index) => (
                  <TouchableOpacity key={option.id} style={[styles.routeChoice, selectedRouteIndex === index && styles.routeChoiceSelected]} onPress={() => selectRoute(index)}>
                    <Text style={styles.routeChoiceTitle}>{option.name}</Text>
                    <Text style={styles.routeChoiceInfo}>{option.summary}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
          <WebView
            ref={mapRef}
            style={styles.map}
            source={{html: MAP_HTML}}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            mixedContentMode="always"
            onLoadEnd={() => setMapReady(true)}
            onError={() => Alert.alert('Hartă indisponibilă', 'Verifică conexiunea la internet pentru încărcarea hărții OpenStreetMap.')}
            setSupportMultipleWindows={false}
            allowFileAccess
          />
          <View style={styles.attribution}>
            <Text style={styles.attributionText}>© OpenStreetMap contributors</Text>
          </View>
          <View style={styles.gpsButtonContainer}>
            <TouchableOpacity style={styles.gpsButton} onPress={centerGPS}>
              <Text style={styles.gpsText}>◎ GPS</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.bottomPanel}>
            <Text style={styles.status}>{navigation ? 'TRASEU CAMION CALCULAT' : 'HARTĂ OSM · GPS'}</Text>
            <Text style={styles.truckInfo}>
              CAMION: {truck.height} m / {truck.width} m / {truck.length} m
              {'\n'}GREUTATE: {truck.weight} t | AXE: {truck.axles}
            </Text>
            {navigation && <Text style={styles.routeSummary}>{routeSummary}</Text>}
            {navigation && routeSpeedLimits.length > 0 && (
              <Text style={styles.speedInfo}>{routeSpeedLimits[0]}</Text>
            )}
            {navigation && <Text style={styles.cameraInfo}>RADARE OSM: {speedCameras.length} · INDICATOARE: {roadFeatures.length} · SEMAFOR: {roadFeatures.filter(item => item.kind === 'semafor').length} · date comunitare, pot fi incomplete</Text>}
            <Text style={styles.vignetteInfo}>ROVINIETĂ: verifică valabilitatea înainte de plecare. Aplicația nu verifică automat plata.</Text>
            <View style={styles.actionRow}>
              <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={saveDestination}>
                <Text style={styles.buttonText}>☆ SALVEAZĂ</Text>
              </TouchableOpacity>
              {navigation ? (
                <TouchableOpacity style={[styles.redButton, styles.halfButton]} onPress={stopNavigation}>
                  <Text style={styles.buttonText}>OPREȘTE</Text>
                </TouchableOpacity>
              ) : routeOptions.length > 0 ? (
                <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={startNavigation}>
                  <Text style={styles.buttonText}>PORNEȘTE NAVIGAȚIA</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={calculateRoute} disabled={loading}>
                  <Text style={styles.buttonText}>CALCULEAZĂ</Text>
                </TouchableOpacity>
              )}
            </View>
            {navigation && routeInstructions.length > 0 && (
              <Text numberOfLines={2} style={styles.instructionText}>{routeInstructions[0]}</Text>
            )}
          </View>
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
  routeChoices: {backgroundColor: '#142B40', paddingVertical: 5, paddingHorizontal: 6},
  routeChoice: {backgroundColor: '#31485C', borderWidth: 2, borderColor: '#31485C', borderRadius: 8, paddingVertical: 6, paddingHorizontal: 12, marginHorizontal: 4, minWidth: 112},
  routeChoiceSelected: {borderColor: '#43D17D', backgroundColor: '#1C5A3C'},
  routeChoiceTitle: {color: '#fff', fontWeight: 'bold', textAlign: 'center'},
  routeChoiceInfo: {color: '#d5e0e8', fontSize: 10, textAlign: 'center', marginTop: 2},
  favoriteItem: {flexDirection: 'row', alignItems: 'center', backgroundColor: '#31485C', borderRadius: 16, margin: 5, paddingLeft: 10},
  favoriteText: {color: '#fff', fontSize: 12},
  favoriteRemove: {color: '#ffaaaa', fontSize: 18, paddingHorizontal: 5},
  map: {flex: 1},
  truckMarker: {backgroundColor: '#FFFFFF', borderColor: '#075BFF', borderWidth: 2, borderRadius: 22, width: 46, height: 46, alignItems: 'center', justifyContent: 'center', elevation: 8},
  truckMarkerText: {fontSize: 27},
  attribution: {position: 'absolute', left: 7, bottom: 166, backgroundColor: 'rgba(255,255,255,0.8)', paddingHorizontal: 5, paddingVertical: 2, borderRadius: 3},
  attributionText: {fontSize: 9, color: '#222'},
  gpsButtonContainer: {position: 'absolute', right: 14, top: 125},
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
