import React, {useEffect, useRef, useState} from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Alert, ScrollView, Keyboard, Linking, ActivityIndicator,
  PermissionsAndroid, Platform, NativeModules, StatusBar, AppState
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
type RoadWarning = {id: string; latitude: number; longitude: number; kind: 'signal' | 'sign'; title: string};
type RouteStep = {instruction: string; coordinate: Coordinates};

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

const MAP_HTML = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#map{height:100%;width:100%;margin:0;padding:0;background:#e8edf0}.leaflet-control-attribution{font-size:10px}.truck-icon{width:46px;height:78px;transform-origin:50% 50%;transition:transform .18s linear;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}.truck-icon svg{display:block;width:100%;height:100%;overflow:visible}.camera-dot{width:13px;height:13px;border-radius:50%;background:#e11d48;border:2px solid white;box-shadow:0 1px 5px #333}</style>
</head><body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
(function(){
 const map=L.map('map',{zoomControl:false}).setView([44.4268,26.1025],7);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
 let routeLayer=null,routeOutline=null,truckMarker=null,destinationMarker=null,cameraLayer=L.layerGroup().addTo(map);
 let warningLayer=L.layerGroup().addTo(map);
 const truckSvg='<div id="truck-icon" class="truck-icon"><svg viewBox="0 0 46 78" xmlns="http://www.w3.org/2000/svg" aria-label="Camion orientat înainte"><rect x="9" y="25" width="28" height="48" rx="4" fill="#d9e1e8" stroke="#263746" stroke-width="2"/><rect x="12" y="29" width="22" height="39" rx="2" fill="#f4f7fa" stroke="#71808c" stroke-width="1.2"/><path d="M14 35H32 M14 41H32 M14 47H32 M14 53H32 M14 59H32" stroke="#a8b4bf" stroke-width="1"/><rect x="5" y="31" width="5" height="15" rx="2" fill="#202a33"/><rect x="36" y="31" width="5" height="15" rx="2" fill="#202a33"/><path d="M10 24 Q10 13 16 7 Q23 2 30 7 Q36 13 36 24 L34 29H12Z" fill="#1674c5" stroke="#17364e" stroke-width="2"/><path d="M15 12 Q23 6 31 12 L33 21H13Z" fill="#9edcf4" stroke="#17364e" stroke-width="1.5"/><path d="M13 22H33L35 28H11Z" fill="#0c4e82" stroke="#17364e" stroke-width="1.3"/><rect x="2" y="13" width="7" height="4" rx="1.5" fill="#263746"/><rect x="37" y="13" width="7" height="4" rx="1.5" fill="#263746"/><rect x="13" y="3" width="6" height="3" rx="1" fill="#fff2b0"/><rect x="27" y="3" width="6" height="3" rx="1" fill="#fff2b0"/><rect x="13" y="69" width="7" height="3" rx="1" fill="#e53935"/><rect x="26" y="69" width="7" height="3" rx="1" fill="#e53935"/><path d="M23 1L19 7H27Z" fill="#ffe082" stroke="#263746" stroke-width=".8"/></svg></div>';
 const truckIcon=L.divIcon({className:'',html:truckSvg,iconSize:[46,78],iconAnchor:[23,39]});
 const cameraIcon=L.divIcon({className:'',html:'<div class="camera-dot"></div>',iconSize:[17,17],iconAnchor:[8,8]});
 const warningIcon=(kind)=>L.divIcon({className:'',html:'<div style="font-size:23px;text-shadow:0 1px 3px #fff">'+(kind==='signal'?'🚦':'⚠️')+'</div>',iconSize:[26,26],iconAnchor:[13,13]});
 const coords=points=>(points||[]).map(p=>[p.latitude,p.longitude]);
 window.TruckNavMap={
  center:function(p){if(p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude))map.setView([p.latitude,p.longitude],17,{animate:true});},
  fit:function(points){const a=coords(points);if(a.length>1)map.fitBounds(a,{padding:[35,35],maxZoom:15});},
  update:function(d){
   if(d.routeCoords&&d.routeCoords.length>1){
    const a=coords(d.routeCoords);if(routeOutline)map.removeLayer(routeOutline);if(routeLayer)map.removeLayer(routeLayer);
    routeOutline=L.polyline(a,{color:'#fff',weight:11,lineCap:'round',lineJoin:'round'}).addTo(map);
    routeLayer=L.polyline(a,{color:'#0066ff',weight:7,lineCap:'round',lineJoin:'round'}).addTo(map);
    const end=d.routeCoords[d.routeCoords.length-1];if(destinationMarker)map.removeLayer(destinationMarker);
    destinationMarker=L.marker([end.latitude,end.longitude]).addTo(map).bindPopup('Destinație');
   }else{if(routeOutline){map.removeLayer(routeOutline);routeOutline=null;}if(routeLayer){map.removeLayer(routeLayer);routeLayer=null;}if(destinationMarker){map.removeLayer(destinationMarker);destinationMarker=null;}}
   cameraLayer.clearLayers();(d.speedCameras||[]).forEach(c=>L.marker([c.latitude,c.longitude],{icon:cameraIcon}).addTo(cameraLayer).bindPopup('Cameră radar fixă OSM'+(c.maxspeed?' · '+c.maxspeed:'')));
   warningLayer.clearLayers();(d.roadWarnings||[]).forEach(w=>L.marker([w.latitude,w.longitude],{icon:warningIcon(w.kind)}).addTo(warningLayer).bindPopup(w.title));
   if(d.position){const p=[d.position.latitude,d.position.longitude];if(!truckMarker)truckMarker=L.marker(p,{icon:truckIcon,zIndexOffset:1000}).addTo(map);else truckMarker.setLatLng(p);
    let heading=Number(d.gpsHeading);
    if(!(Number(d.gpsSpeedKmh)>2&&Number.isFinite(heading)&&heading>=0)&&d.routeCoords&&d.routeCoords.length>1){
      let nearest=0,best=Infinity;d.routeCoords.forEach((point,index)=>{const dx=point.latitude-d.position.latitude,dy=point.longitude-d.position.longitude,dist=dx*dx+dy*dy;if(dist<best){best=dist;nearest=index;}});
      const a=d.routeCoords[Math.min(nearest+1,d.routeCoords.length-1)];if(a&&nearest<d.routeCoords.length-1){const lat1=d.position.latitude*Math.PI/180,lat2=a.latitude*Math.PI/180,dlon=(a.longitude-d.position.longitude)*Math.PI/180;heading=(Math.atan2(Math.sin(dlon)*Math.cos(lat2),Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(dlon))*180/Math.PI+360)%360;}
    }
    const el=truckMarker.getElement();if(el){const inner=el.querySelector('#truck-icon');if(inner&&Number.isFinite(heading))inner.style.transform='rotate('+heading+'deg)';}
    if(d.isDriving){if(map.getZoom()!==17)map.setZoom(17,{animate:false});map.panTo(p,{animate:true,duration:0.35});}
   }else if(truckMarker){map.removeLayer(truckMarker);truckMarker=null;}
  }
 };
 setTimeout(()=>window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('TRUCKNAV_MAP_READY'),300);
})();
</script></body></html>`;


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

function numberOrThrow(value: string, label: string): number {
  const parsed = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Verifică valoarea pentru ${label}.`);
  }
  return parsed;
}

export default function App() {
  const mapRef = useRef<WebView | null>(null);
  const watchRef = useRef<number | null>(null);
  const announcedStepRef = useRef<number>(-1);
  const offRouteCountRef = useRef<number>(0);
  const deviationDetectedRef = useRef<boolean>(false);
  const reroutingRef = useRef<boolean>(false);
  const lastRerouteAttemptRef = useRef<number>(0);
  const lastBackgroundResumeRef = useRef<number>(0);
  function sendMapCommand(command: 'center' | 'fit' | 'update', payload: any) {
    mapRef.current?.injectJavaScript(`window.TruckNavMap && window.TruckNavMap.${command}(${JSON.stringify(payload)}); true;`);
  }


  const [position, setPosition] = useState<Coordinates | null>(null);
  const [gpsSpeedKmh, setGpsSpeedKmh] = useState<number | null>(null);
  const [gpsTimestamp, setGpsTimestamp] = useState(0);
  const [mapReady, setMapReady] = useState(false);
  const [destination, setDestination] = useState('');
  const [destinationCoordinates, setDestinationCoordinates] = useState<Coordinates | null>(null);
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
  const [speedCameras, setSpeedCameras] = useState<SpeedCamera[]>([]);
  const [roadWarnings, setRoadWarnings] = useState<RoadWarning[]>([]);
  const announcedWarningsRef = useRef<Set<string>>(new Set());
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
    return () => {
      if (watchRef.current !== null) Geolocation.clearWatch(watchRef.current);
    };
  }, []);

  useEffect(() => {
    if (mapReady) sendMapCommand('update', {position, routeCoords, speedCameras, roadWarnings, isDriving, gpsHeading, gpsSpeedKmh});
  }, [mapReady, position, routeCoords, speedCameras, roadWarnings, isDriving, gpsHeading, gpsSpeedKmh, gpsTimestamp]);

  useEffect(() => {
    if (mapReady && position && routeCoords.length < 2) {
      sendMapCommand('center', position);
    }
  }, [mapReady, position, routeCoords.length]);

  useEffect(() => {
    if (!isDriving || !position || routeCoords.length < 2 || reroutingRef.current) return;
    let nearest = Infinity;
    for (let i = 0; i < routeCoords.length; i++) {
      const d = distanceMeters(position, routeCoords[i]);
      if (d < nearest) nearest = d;
    }
    const now = Date.now();
    if (nearest <= 65) {
      offRouteCountRef.current = 0;
      if (!deviationDetectedRef.current) return;
      deviationDetectedRef.current = false;
      if (now - lastRerouteAttemptRef.current < 20000) return;
      lastRerouteAttemptRef.current = now;
      reroutingRef.current = true;
      NativeModules.DrivingTracking?.speak('Ai revenit pe traseu. Actualizez instrucțiunile de navigație.').catch(() => {});
      calculateRoute().finally(() => { reroutingRef.current = false; });
      return;
    }
    deviationDetectedRef.current = true;
    offRouteCountRef.current += 1;
    if (offRouteCountRef.current < 2 || now - lastRerouteAttemptRef.current < 20000) return;
    offRouteCountRef.current = 0;
    deviationDetectedRef.current = false;
    lastRerouteAttemptRef.current = now;
    reroutingRef.current = true;
    NativeModules.DrivingTracking?.speak('Ai părăsit traseul. Recalculez ruta.').catch(() => {});
    calculateRoute().finally(() => { reroutingRef.current = false; });
  }, [isDriving, position, routeCoords]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && isDriving && Date.now() - lastBackgroundResumeRef.current > 10000) {
        lastBackgroundResumeRef.current = Date.now();
        reroutingRef.current = true;
        calculateRoute().finally(() => { reroutingRef.current = false; });
      }
    });
    return () => subscription.remove();
  }, [isDriving]);

  useEffect(() => {
    if (!isDriving || !position || routeSteps.length === 0) return;
    const next = routeSteps[activeStepIndex];
    if (!next) return;
    const distanceToManeuver = distanceMeters(position, next.coordinate);
    if (distanceToManeuver < 650 && announcedStepRef.current !== activeStepIndex) {
      announcedStepRef.current = activeStepIndex;
      NativeModules.DrivingTracking?.speak(next.instruction).catch((error: any) =>
        console.log('Anunț vocal indisponibil:', error),
      );
    }
    if (distanceToManeuver < 45 && activeStepIndex < routeSteps.length - 1) {
      setActiveStepIndex(index => Math.min(index + 1, routeSteps.length - 1));
    }
  }, [isDriving, position, routeSteps, activeStepIndex]);

  useEffect(() => {
    if (!isDriving || !position || roadWarnings.length === 0) return;
    const warning = roadWarnings.find(item =>
      !announcedWarningsRef.current.has(item.id) &&
      distanceMeters(position, item) < 350
    );
    if (!warning) return;
    announcedWarningsRef.current.add(warning.id);
    const message = warning.kind === 'signal'
      ? 'Atenție, urmează o intersecție cu semafor.'
      : `Atenție, ${warning.title}.`;
    NativeModules.DrivingTracking?.speak(message).catch((error: any) =>
      console.log('Avertizare rutieră vocală indisponibilă:', error),
    );
  }, [isDriving, position, roadWarnings]);

  useEffect(() => {
    if (!isDriving || !mapReady || !position) return;
    sendMapCommand('center', position);
  }, [isDriving, mapReady, position, gpsHeading]);

  useEffect(() => {
    if (mapReady && routeCoords.length >= 2) {
      const timer = setTimeout(() => {
        sendMapCommand('fit', routeCoords);
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [mapReady, routeCoords]);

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

  async function requestGPS() {
    if (watchRef.current !== null) {
      Geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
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
        if (location.coords.heading != null && location.coords.heading >= 0) setGpsHeading(location.coords.heading);
        sendMapCommand('center', coords);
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
      {enableHighAccuracy: true, distanceFilter: 0, interval: 1000, fastestInterval: 500, maximumAge: 1000, timeout: 20000, forceRequestLocation: true, showLocationDialog: true},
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

  async function loadRoadWarnings(points: Coordinates[]) {
    setRoadWarnings([]);
    announcedWarningsRef.current.clear();
    if (points.length < 2) return;
    const stride = Math.max(1, Math.floor(points.length / 35));
    const samples = points.filter((_, index) => index % stride === 0);
    const clauses = samples.map(point => {
      const lat = point.latitude.toFixed(5);
      const lon = point.longitude.toFixed(5);
      return `node(around:65,${lat},${lon})[highway=traffic_signals];
        node(around:65,${lat},${lon})[traffic_sign];
        node(around:65,${lat},${lon})[maxheight];
        node(around:65,${lat},${lon})[maxweight];
        node(around:65,${lat},${lon})[maxwidth];
        node(around:65,${lat},${lon})[hgv];`;
    }).join('');
    const query = `[out:json][timeout:25];(${clauses});out body;`;
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
      const data = await response.json();
      const warnings: RoadWarning[] = (data.elements || []).map((item: any) => {
        const tags = item.tags || {};
        const isSignal = tags.highway === 'traffic_signals';
        const details: string[] = [];
        if (tags.maxheight) details.push(`înălțime maximă ${tags.maxheight} metri`);
        if (tags.maxweight) details.push(`greutate maximă ${tags.maxweight} tone`);
        if (tags.maxwidth) details.push(`lățime maximă ${tags.maxwidth} metri`);
        if (tags.hgv === 'no') details.push('acces interzis camioanelor');
        if (tags.traffic_sign) details.push(`indicator ${String(tags.traffic_sign).replace(/[_;]/g, ' ')}`);
        return {
          id: String(item.id),
          latitude: Number(item.lat),
          longitude: Number(item.lon),
          kind: isSignal ? 'signal' as const : 'sign' as const,
          title: isSignal ? 'Semafor / intersecție semaforizată · date OpenStreetMap' :
            (details.length ? 'Atenție: ' + details.join(' · ') : 'Indicator rutier · date OpenStreetMap'),
        };
      }).filter((item: RoadWarning) => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
      const unique = Array.from(new Map(warnings.map(item => [item.id, item])).values());
      setRoadWarnings(unique);
    } catch (error) {
      console.log('Indicatoare și semafoare OSM indisponibile:', error);
      setRoadWarnings([]);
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
      setDestinationCoordinates(target);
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
      announcedStepRef.current = -1;
      offRouteCountRef.current = 0;
      deviationDetectedRef.current = false;
      announcedWarningsRef.current.clear();
      setActiveStepIndex(0);
      setRouteSpeedLimits(['Valhalla / OpenStreetMap · datele de viteză pot fi incomplete']);
      setNavigation(true);
      loadSpeedCameras(validPoints);
      loadRoadWarnings(validPoints);
      requestAnimationFrame(() => {
        sendMapCommand('fit', validPoints);
      });
    } catch (error: any) {
      Alert.alert('Traseu indisponibil', error?.message || 'A apărut o eroare la calcularea traseului.');
    } finally {
      setLoading(false);
    }
  }

  async function startTrip() {
    if (routeCoords.length < 2) {
      Alert.alert('Traseu indisponibil', 'Calculează mai întâi traseul camionului.');
      return;
    }
    if (!position) {
      Alert.alert('GPS indisponibil', 'Aștept poziția GPS înainte de pornirea cursei.');
      return;
    }
    const target = destinationCoordinates || await geocodeDestination(destination.trim()).catch(() => null);
    if (!target) {
      Alert.alert('Destinație', 'Nu pot salva destinația pentru recalcularea automată. Calculează din nou traseul.');
      return;
    }
    try {
      await NativeModules.DrivingTracking?.setNavigationRoute(
        JSON.stringify(routeCoords),
        target.latitude,
        target.longitude,
        JSON.stringify(truck),
      );
    } catch (error) {
      console.log('Nu am putut salva ruta pentru serviciul GPS:', error);
    }
    setActiveStepIndex(0);
    announcedStepRef.current = -1;
    offRouteCountRef.current = 0;
    deviationDetectedRef.current = false;
    lastRerouteAttemptRef.current = 0;
    setIsDriving(true);
    setNavigation(true);
    requestAnimationFrame(() => {
      sendMapCommand('center', position);
    });
  }

  function exitFullScreen() {
    setIsDriving(false);
    requestAnimationFrame(() => {
      if (routeCoords.length > 1) sendMapCommand('fit', routeCoords);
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
    NativeModules.DrivingTracking?.stopSpeech?.();
    NativeModules.DrivingTracking?.clearNavigationRoute?.().catch(() => {});
    announcedStepRef.current = -1;
    offRouteCountRef.current = 0;
    setIsDriving(false);
    setNavigation(false);
    setRouteCoords([]);
    setRouteSummary('');
    setRouteInstructions([]);
    setRouteSteps([]);
    setActiveStepIndex(0);
    setSpeedCameras([]);
    setRoadWarnings([]);
    announcedWarningsRef.current.clear();
    setRouteSpeedLimits([]);
  }

  function centerGPS() {
    if (!position) {
      requestGPS();
      return;
    }
    sendMapCommand('center', position);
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

          <WebView
            ref={mapRef}
            style={isDriving ? styles.mapFullScreen : styles.map}
            source={{html: MAP_HTML}}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            onMessage={event => {
              if (event.nativeEvent.data === 'TRUCKNAV_MAP_READY') setMapReady(true);
            }}
            onError={event => console.log('Eroare hartă OpenStreetMap:', event.nativeEvent)}
            setSupportMultipleWindows={false}
          />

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
