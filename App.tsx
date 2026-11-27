import React, {useEffect, useRef, useState} from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Alert, ScrollView, Keyboard, Linking, ActivityIndicator,
  PermissionsAndroid, Platform
} from 'react-native';
import MapView, {Marker, Polyline, UrlTile} from 'react-native-maps';
import Geolocation from '@react-native-community/geolocation';
import AsyncStorage from '@react-native-async-storage/async-storage';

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

const INITIAL_REGION = {
  latitude: 44.4268,
  longitude: 26.1025,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const HERE_ROUTING_URL = 'https://router.hereapi.com/v8/routes';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

// HERE Flexible Polyline decoder (2D/3D). Coordinates are returned as [lat, lon].
function decodeFlexiblePolyline(encoded: string): Coordinates[] {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let index = 0;

  const decodeUnsignedVarint = (): number => {
    let result = 0;
    let shift = 0;
    let value: number;
    do {
      if (index >= encoded.length) throw new Error('Geometrie HERE incompletă.');
      const char = encoded[index++];
      value = alphabet.indexOf(char);
      if (value < 0) throw new Error('Geometrie HERE invalidă.');
      result |= (value & 0x1f) << shift;
      shift += 5;
    } while (value >= 0x20);
    return result;
  };

  const decodeSigned = (): number => {
    const value = decodeUnsignedVarint();
    return value & 1 ? ~(value >> 1) : value >> 1;
  };

  if (!encoded || encoded.length < 4) return [];
  const version = decodeUnsignedVarint();
  if (version !== 1) throw new Error('Versiune de geometrie HERE neacceptată.');
  const precision = decodeUnsignedVarint();
  const thirdDim = decodeUnsignedVarint();
  if (thirdDim !== 0) decodeUnsignedVarint();

  const factor = Math.pow(10, precision);
  let lat = 0;
  let lon = 0;
  const points: Coordinates[] = [];

  while (index < encoded.length) {
    lat += decodeSigned();
    lon += decodeSigned();
    if (thirdDim !== 0) decodeSigned();
    points.push({latitude: lat / factor, longitude: lon / factor});
  }
  return points;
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

  const [position, setPosition] = useState<Coordinates | null>(null);
  const [destination, setDestination] = useState('');
  const [hereApiKey, setHereApiKey] = useState('');
  const [routeCoords, setRouteCoords] = useState<Coordinates[]>([]);
  const [loading, setLoading] = useState(false);
  const [navigation, setNavigation] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [routeSummary, setRouteSummary] = useState('');
  const [routeInstructions, setRouteInstructions] = useState<string[]>([]);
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
    requestGPS();
    return () => {
      if (watchRef.current !== null) Geolocation.clearWatch(watchRef.current);
    };
  }, []);

  async function loadSettings() {
    try {
      const [key, savedTruck, savedPlaces] = await Promise.all([
        AsyncStorage.getItem('here_api_key'),
        AsyncStorage.getItem('truck_settings'),
        AsyncStorage.getItem('saved_destinations'),
      ]);
      if (key) setHereApiKey(key);
      if (savedTruck) setTruck({...truck, ...JSON.parse(savedTruck)});
      if (savedPlaces) setSavedDestinations(JSON.parse(savedPlaces));
    } catch (error) {
      console.log('Eroare la încărcarea setărilor:', error);
    }
  }

  async function saveSettings() {
    try {
      await Promise.all([
        AsyncStorage.setItem('here_api_key', hereApiKey.trim()),
        AsyncStorage.setItem('truck_settings', JSON.stringify(truck)),
      ]);
      Alert.alert('Succes', 'Setările camionului și cheia HERE au fost salvate.');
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

    Geolocation.getCurrentPosition(
      location => {
        const coords = {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        };
        setPosition(coords);
        mapRef.current?.animateToRegion({...coords, latitudeDelta: 0.04, longitudeDelta: 0.04});
      },
      error => Alert.alert('GPS', error.message),
      {enableHighAccuracy: true, timeout: 20000, maximumAge: 5000},
    );

    watchRef.current = Geolocation.watchPosition(
      location => setPosition({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      }),
      error => console.log('GPS watch:', error),
      {enableHighAccuracy: true, distanceFilter: 10, interval: 3000, fastestInterval: 2000},
    );
  }

  async function geocodeDestination(query: string): Promise<Coordinates> {
    const url = `${NOMINATIM_URL}?format=jsonv2&limit=1&country=Romania&countrycodes=ro&q=${encodeURIComponent(query)}`;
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
    if (!hereApiKey.trim()) {
      Alert.alert('Cheie HERE', 'Introdu cheia API HERE în Setări.');
      setShowSettings(true);
      return;
    }

    setLoading(true);
    try {
      const target = await geocodeDestination(destination.trim());
      const heightCm = Math.round(numberOrThrow(truck.height, 'înălțime') * 100);
      const widthCm = Math.round(numberOrThrow(truck.width, 'lățime') * 100);
      const lengthCm = Math.round(numberOrThrow(truck.length, 'lungime') * 100);
      const weightKg = Math.round(numberOrThrow(truck.weight, 'greutate') * 1000);
      const axleCount = Math.round(numberOrThrow(truck.axles, 'număr axe'));

      const params = new URLSearchParams({
        origin: `${position.latitude},${position.longitude}`,
        destination: `${target.latitude},${target.longitude}`,
        transportMode: 'truck',
        routingMode: 'fast',
        return: 'polyline,summary,actions,instructions',
        spans: 'maxSpeed',
        lang: 'ro-RO',
        'vehicle[height]': String(heightCm),
        'vehicle[width]': String(widthCm),
        'vehicle[length]': String(lengthCm),
        'vehicle[grossWeight]': String(weightKg),
        'vehicle[currentWeight]': String(weightKg),
        'vehicle[axleCount]': String(axleCount),
        'avoid[features]': 'uTurns',
        apiKey: hereApiKey.trim(),
      });

      const response = await fetch(`${HERE_ROUTING_URL}?${params.toString()}`);
      const data = await response.json();
      if (!response.ok || data?.error) {
        throw new Error(data?.cause || data?.title || data?.error_description || `HERE a răspuns cu HTTP ${response.status}.`);
      }
      const sections = data?.routes?.[0]?.sections;
      if (!Array.isArray(sections) || sections.length === 0) {
        throw new Error('HERE nu a găsit un traseu pentru dimensiunile camionului introduse.');
      }

      const allPoints: Coordinates[] = [];
      const instructions: string[] = [];
      const speedValues = new Set<string>();
      let totalLength = 0;
      let totalDuration = 0;
      sections.forEach((section: any) => {
        if (section.polyline) allPoints.push(...decodeFlexiblePolyline(section.polyline));
        (section.spans || []).forEach((span: any) => {
          if (typeof span.maxSpeed === 'number' && Number.isFinite(span.maxSpeed)) {
            speedValues.add(`${Math.round(span.maxSpeed * 3.6)} km/h`);
          } else if (span.maxSpeed === 'unlimited') {
            speedValues.add('fără limită indicată');
          }
        });
        totalLength += Number(section.summary?.length || 0);
        totalDuration += Number(section.summary?.duration || 0);
        (section.actions || []).forEach((action: any) => {
          if (action.instruction) instructions.push(action.instruction);
        });
      });
      if (allPoints.length < 2) throw new Error('HERE a returnat un traseu fără geometrie validă.');

      setRouteCoords(allPoints);
      setRouteSummary(`${(totalLength / 1000).toFixed(1)} km · ${Math.round(totalDuration / 60)} min`);
      setRouteInstructions(instructions);
      setRouteSpeedLimits(Array.from(speedValues));
      setNavigation(true);
      loadSpeedCameras(allPoints);
      mapRef.current?.fitToCoordinates(allPoints, {
        edgePadding: {top: 100, right: 45, bottom: 210, left: 45},
        animated: true,
      });
    } catch (error: any) {
      Alert.alert('Traseu indisponibil', error?.message || 'A apărut o eroare la calcularea traseului.');
    } finally {
      setLoading(false);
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

  function stopNavigation() {
    setNavigation(false);
    setRouteCoords([]);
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
      <View style={styles.header}>
        <Text style={styles.headerTitle}>TRUCK NAV ROMÂNIA</Text>
        <TouchableOpacity style={styles.settingsButton} onPress={() => setShowSettings(!showSettings)}>
          <Text style={styles.buttonText}>⚙ SETĂRI</Text>
        </TouchableOpacity>
      </View>

      {showSettings ? (
        <ScrollView style={styles.settings} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionTitle}>HERE ROUTING API</Text>
          <Text style={styles.helpText}>Cheia HERE se obține gratuit în contul HERE Platform. Nu mai este necesară cheia Google Maps.</Text>
          <TextInput
            style={styles.input}
            value={hereApiKey}
            onChangeText={setHereApiKey}
            placeholder="Introdu cheia API HERE"
            placeholderTextColor="#888"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Text style={styles.sectionTitle}>DATE CAMION</Text>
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
              onSubmitEditing={calculateRoute}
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

          <MapView
            ref={mapRef}
            style={styles.map}
            mapType="none"
            initialRegion={INITIAL_REGION}
            showsUserLocation={!!position}
            showsMyLocationButton={false}
            loadingEnabled={true}
          >
            <UrlTile urlTemplate={OSM_TILE_URL} maximumZ={19} tileSize={256} />
            {position && <Marker coordinate={position} title="Poziția camionului" pinColor="blue" />}
            {routeCoords.length > 0 && <Polyline coordinates={routeCoords} strokeWidth={6} strokeColor="#1976D2" />}
            {speedCameras.map(camera => (
              <Marker key={camera.id} coordinate={{latitude: camera.latitude, longitude: camera.longitude}} title="Cameră radar fixă (OpenStreetMap)" description={camera.maxspeed ? `Limită mapată: ${camera.maxspeed}` : 'Limită de viteză neprecizată'} pinColor="red" />
            ))}
          </MapView>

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
              <Text style={styles.speedInfo}>LIMITE DE VITEZĂ PE TRASEU (HERE): {routeSpeedLimits.slice(0, 8).join(' · ')}</Text>
            )}
            {navigation && <Text style={styles.cameraInfo}>RADARE FIXE OSM ÎN ZONA TRASEULUI: {speedCameras.length} · date comunitare, pot fi incomplete</Text>}
            <Text style={styles.vignetteInfo}>ROVINIETĂ: verifică valabilitatea înainte de plecare. Aplicația nu verifică automat plata.</Text>
            <View style={styles.actionRow}>
              <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={saveDestination}>
                <Text style={styles.buttonText}>☆ SALVEAZĂ</Text>
              </TouchableOpacity>
              {navigation ? (
                <TouchableOpacity style={[styles.redButton, styles.halfButton]} onPress={stopNavigation}>
                  <Text style={styles.buttonText}>OPREȘTE</Text>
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
  favoriteItem: {flexDirection: 'row', alignItems: 'center', backgroundColor: '#31485C', borderRadius: 16, margin: 5, paddingLeft: 10},
  favoriteText: {color: '#fff', fontSize: 12},
  favoriteRemove: {color: '#ffaaaa', fontSize: 18, paddingHorizontal: 5},
  map: {flex: 1},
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
