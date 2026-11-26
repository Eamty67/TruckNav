

import React, {useEffect, useRef, useState} from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  Alert, ScrollView, Keyboard, Linking, ActivityIndicator,
  PermissionsAndroid, Platform
} from 'react-native';
import MapView, {Marker, Polyline, PROVIDER_GOOGLE} from 'react-native-maps';
import Geolocation from '@react-native-community/geolocation';
import AsyncStorage from '@react-native-async-storage/async-storage';

const INITIAL_REGION = {
  latitude: 44.4268,
  longitude: 26.1025,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08
};

export default function App() {
  const mapRef = useRef(null);
  const watchRef = useRef(null);

  const [position, setPosition] = useState(null);
  const [destination, setDestination] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [routeCoords, setRouteCoords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [navigation, setNavigation] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [truck, setTruck] = useState({
    height: '4.00',
    width: '2.55',
    length: '16.50',
    weight: '40',
    axles: '5'
  });

  useEffect(() => {
    loadSettings();
    requestGPS();

    return () => {
      if (watchRef.current !== null) {
        Geolocation.clearWatch(watchRef.current);
      }
    };
  }, []);

  async function loadSettings() {
    try {
      const key = await AsyncStorage.getItem('google_api_key');
      const savedTruck = await AsyncStorage.getItem('truck_settings');

      if (key) setApiKey(key);
      if (savedTruck) setTruck(JSON.parse(savedTruck));
    } catch (e) {
      console.log(e);
    }
  }

  async function saveSettings() {
    try {
      await AsyncStorage.setItem('google_api_key', apiKey);
      await AsyncStorage.setItem('truck_settings', JSON.stringify(truck));
      Alert.alert('Succes', 'Setările au fost salvate.');
      setShowSettings(false);
    } catch (e) {
      Alert.alert('Eroare', 'Nu s-au putut salva setările.');
    }
  }

  async function requestGPS() {
    if (Platform.OS === 'android') {
      const permission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );

      if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
        Alert.alert('GPS', 'Permisiunea GPS este necesară.');
        return;
      }
    }

    Geolocation.getCurrentPosition(
      location => {
        const coords = {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude
        };

        setPosition(coords);

        mapRef.current?.animateToRegion({
          ...coords,
          latitudeDelta: 0.04,
          longitudeDelta: 0.04
        });
      },
      error => Alert.alert('GPS', error.message),
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 5000
      }
    );

    watchRef.current = Geolocation.watchPosition(
      location => {
        const coords = {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude
        };

        setPosition(coords);
      },
      error => console.log(error),
      {
        enableHighAccuracy: true,
        distanceFilter: 10,
        interval: 3000,
        fastestInterval: 2000
      }
    );
  }

  function decodePolyline(encoded) {
    let points = [];
    let index = 0;
    let lat = 0;
    let lng = 0;

    while (index < encoded.length) {
      let b, shift = 0, result = 0;

      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);

      const dlat = (result & 1) ? ~(result >> 1) : (result >> 1);
      lat += dlat;

      shift = 0;
      result = 0;

      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);

      const dlng = (result & 1) ? ~(result >> 1) : (result >> 1);
      lng += dlng;

      points.push({
        latitude: lat / 1e5,
        longitude: lng / 1e5
      });
    }

    return points;
  }

  async function calculateRoute() {
    Keyboard.dismiss();

    if (!position) {
      Alert.alert('GPS', 'Aștept poziția GPS.');
      return;
    }

    if (!destination.trim()) {
      Alert.alert('Destinație', 'Introdu destinația.');
      return;
    }

    if (!apiKey.trim()) {
      Alert.alert('Google API', 'Introdu cheia API în setări.');
      setShowSettings(true);
      return;
    }

    setLoading(true);

    try {
      const origin = `${position.latitude},${position.longitude}`;
      const dest = encodeURIComponent(destination + ', România');

      const url =
        'https://maps.googleapis.com/maps/api/directions/json' +
        `?origin=${origin}` +
        `&destination=${dest}` +
        '&mode=driving' +
        '&region=ro' +
        `&key=${encodeURIComponent(apiKey.trim())}`;

      const response = await fetch(url);
      const data = await response.json();

      if (data.status !== 'OK' || !data.routes?.length) {
        throw new Error(data.error_message || data.status || 'Traseu indisponibil');
      }

      const points = decodePolyline(
        data.routes[0].overview_polyline.points
      );

      setRouteCoords(points);
      setNavigation(true);

      mapRef.current?.fitToCoordinates(points, {
        edgePadding: {top: 100, right: 50, bottom: 180, left: 50},
        animated: true
      });

    } catch (error) {
      Alert.alert('Traseu indisponibil', error.message);
    } finally {
      setLoading(false);
    }
  }

  function openGoogleNavigation() {
    if (!destination.trim()) {
      Alert.alert('Destinație', 'Introdu destinația.');
      return;
    }

    const url =
      'https://www.google.com/maps/dir/?api=1' +
      '&destination=' + encodeURIComponent(destination + ', România') +
      '&travelmode=driving';

    Linking.openURL(url);
  }

  function stopNavigation() {
    setNavigation(false);
    setRouteCoords([]);
    setDestination('');
  }

  function centerGPS() {
    if (!position) {
      requestGPS();
      return;
    }

    mapRef.current?.animateToRegion({
      ...position,
      latitudeDelta: 0.025,
      longitudeDelta: 0.025
    });
  }

  function updateTruck(field, value) {
    setTruck(previous => ({
      ...previous,
      [field]: value
    }));
  }

  const truckFields = [
    ['height', 'Înălțime (m)'],
    ['width', 'Lățime (m)'],
    ['length', 'Lungime (m)'],
    ['weight', 'Greutate totală (tone)'],
    ['axles', 'Număr axe']
  ];

  return (
    <View style={styles.container}>

      <View style={styles.header}>
        <Text style={styles.headerTitle}>TRUCK NAV ROMÂNIA</Text>
        <TouchableOpacity
          style={styles.settingsButton}
          onPress={() => setShowSettings(!showSettings)}>
          <Text style={styles.buttonText}>⚙ SETĂRI</Text>
        </TouchableOpacity>
      </View>

      {showSettings ? (
        <ScrollView style={styles.settings}>
          <Text style={styles.sectionTitle}>GOOGLE MAPS API KEY</Text>

          <TextInput
            style={styles.input}
            value={apiKey}
            onChangeText={setApiKey}
            placeholder="Introdu cheia Google API"
            placeholderTextColor="#999"
            autoCapitalize="none"
          />

          <Text style={styles.sectionTitle}>DATE CAMION</Text>

          {truckFields.map(([field, label]) => (
            <View key={field}>
              <Text style={styles.label}>{label}</Text>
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

          <TouchableOpacity
            style={styles.redButton}
            onPress={() => setShowSettings(false)}>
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

            <TouchableOpacity
              style={styles.searchButton}
              onPress={calculateRoute}
              disabled={loading}>
              {loading ?
                <ActivityIndicator color="#fff" /> :
                <Text style={styles.buttonText}>CAUTĂ</Text>
              }
            </TouchableOpacity>
          </View>

          <MapView
            ref={mapRef}
            provider={PROVIDER_GOOGLE}
            style={styles.map}
            initialRegion={INITIAL_REGION}
            showsUserLocation={true}
            showsMyLocationButton={false}
            followsUserLocation={false}
            loadingEnabled={true}>

            {position && (
              <Marker
                coordinate={position}
                title="Poziția camionului"
                pinColor="blue"
              />
            )}

            {routeCoords.length > 0 && (
              <Polyline
                coordinates={routeCoords}
                strokeWidth={6}
                strokeColor="#1976D2"
              />
            )}
          </MapView>

          <View style={styles.gpsButtonContainer}>
            <TouchableOpacity style={styles.gpsButton} onPress={centerGPS}>
              <Text style={styles.gpsText}>◎ GPS</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.bottomPanel}>
            <Text style={styles.status}>
              {navigation ? 'TRASEU CALCULAT' : 'GPS DISPONIBIL'}
            </Text>

            <Text style={styles.truckInfo}>
              CAMION: {truck.height}m / {truck.width}m / {truck.length}m
              {'\n'}
              GREUTATE: {truck.weight} tone | AXE: {truck.axles}
            </Text>

            {navigation ? (
              <>
                <TouchableOpacity
                  style={styles.greenButton}
                  onPress={openGoogleNavigation}>
                  <Text style={styles.buttonText}>
                    PORNEȘTE NAVIGAȚIA GOOGLE
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.redButton}
                  onPress={stopNavigation}>
                  <Text style={styles.buttonText}>OPREȘTE TRASEUL</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={styles.greenButton}
                onPress={openGoogleNavigation}>
                <Text style={styles.buttonText}>
                  NAVIGHEAZĂ CU GOOGLE MAPS
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#101820'
  },
  header: {
    height: 58,
    backgroundColor: '#142B40',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12
  },
  headerTitle: {
    color: '#fff',
    fontSize: 17,
    fontWeight: 'bold'
  },
  settingsButton: {
    backgroundColor: '#34495e',
    padding: 10,
    borderRadius: 7
  },
  buttonText: {
    color: '#fff',
    fontWeight: 'bold',
    textAlign: 'center'
  },
  searchPanel: {
    flexDirection: 'row',
    padding: 9,
    backgroundColor: '#203448'
  },
  destinationInput: {
    flex: 1,
    backgroundColor: '#fff',
    color: '#111',
    borderRadius: 7,
    paddingHorizontal: 12,
    height: 47
  },
  searchButton: {
    backgroundColor: '#1674C5',
    marginLeft: 7,
    paddingHorizontal: 17,
    justifyContent: 'center',
    borderRadius: 7
  },
  map: {
    flex: 1
  },
  gpsButtonContainer: {
    position: 'absolute',
    right: 14,
    top: 125
  },
  gpsButton: {
    backgroundColor: '#fff',
    padding: 13,
    borderRadius: 30,
    elevation: 5
  },
  gpsText: {
    color: '#1674C5',
    fontWeight: 'bold',
    fontSize: 16
  },
  bottomPanel: {
    backgroundColor: '#142B40',
    padding: 12
  },
  status: {
    color: '#43D17D',
    fontWeight: 'bold',
    fontSize: 16,
    textAlign: 'center'
  },
  truckInfo: {
    color: '#fff',
    fontSize: 12,
    textAlign: 'center',
    marginVertical: 8,
    lineHeight: 19
  },
  greenButton: {
    backgroundColor: '#16864A',
    padding: 14,
    borderRadius: 8,
    marginTop: 8
  },
  redButton: {
    backgroundColor: '#B83232',
    padding: 13,
    borderRadius: 8,
    marginTop: 8
  },
  settings: {
    padding: 15
  },
  sectionTitle: {
    color: '#43D17D',
    fontWeight: 'bold',
    fontSize: 16,
    marginTop: 15,
    marginBottom: 10
  },
  label: {
    color: '#fff',
    marginBottom: 5
  },
  input: {
    backgroundColor: '#fff',
    color: '#111',
    borderRadius: 7,
    paddingHorizontal: 12,
    marginBottom: 10,
    height: 46
  }
});0

