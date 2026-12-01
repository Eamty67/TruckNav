
  useEffect(() => {
    if (!isDriving || !position || rovinietaZones.length === 0 || routeCoords.length < 2) return;
    const currentProgress = routeProgressMeters(position, routeCoords);
    for (const zone of rovinietaZones) {
      const id = zone.id;
      if (passedRovinietaZonesRef.current.has(id)) continue;
      // Localitatea este doar un reper de zonă; nu reprezintă poziția exactă a camerei.
      if (distanceToRouteMeters(zone, routeCoords) > 2500) continue;
      const zoneProgress = routeProgressMeters(zone, routeCoords);
      const distance = zoneProgress - currentProgress;
      if (currentProgress - zoneProgress > 250 && distanceToRouteMeters(position, routeCoords) < 70) {
        passedRovinietaZonesRef.current.add(id);
        lastRovinietaDistancesRef.current.delete(id);
        continue;
      }
      const previousDistance = lastRovinietaDistancesRef.current.get(id);
      const stages = [
        {key:'1500', limit:1500, message:'Atenție! În aproximativ 1,5 kilometri urmează o zonă de control al rovinietei.'},
        {key:'1000', limit:1000, message:'Atenție! În aproximativ un kilometru, zonă de control al rovinietei.'},
        {key:'500', limit:500, message:'Atenție! În aproximativ 500 de metri, zonă de control al rovinietei.'},
      ];
      const nextStage = previousDistance === undefined
        ? (distance <= 1500 && distance >= -250 ? stages.find(stage => distance <= stage.limit) : undefined)
        : stages.find(stage => previousDistance > stage.limit && distance <= stage.limit);
      lastRovinietaDistancesRef.current.set(id,distance);
      if (!nextStage || announcedRovinietaStagesRef.current.has(id+':'+nextStage.key)) continue;
      announcedRovinietaStagesRef.current.add(id+':'+nextStage.key);
      speakNavigation(nextStage.message);
    }
  }, [isDriving, position, rovinietaZones, routeCoords]);

  useEffect(() => {
    if (!isDriving || !position || roadSpeedLimits.length === 0 || routeCoords.length < 2) return;
    const currentProgress = routeProgressMeters(position, routeCoords);
    let nearest: {record: RoadSpeedLimit; distance: number} | null = null;
    for (const record of roadSpeedLimits) {
      const distance = distanceToRouteMeters(position, record.coordinates);
      if (distance <= 45 && (!nearest || distance < nearest.distance)) nearest = {record, distance};
    }

    // Caută înainte pe traseu următorul segment cu limită mai mică.
    // Folosește poziția segmentului pe ruta calculată, nu distanța în linie dreaptă.
    if (nearest) {
      let upcoming: {record: RoadSpeedLimit; progress: number; lateral: number} | null = null;
      for (const record of roadSpeedLimits) {
        if (record.limitKmh >= nearest.record.limitKmh || !record.coordinates.length) continue;
        let closestPoint = record.coordinates[0];
        let lateral = Infinity;
        for (const coordinate of record.coordinates) {
          const distance = distanceToRouteMeters(coordinate, routeCoords);
          if (distance < lateral) {
            lateral = distance;
            closestPoint = coordinate;
          }
        }
        if (lateral > 45) continue;
        const progress = routeProgressMeters(closestPoint, routeCoords);
        const remaining = progress - currentProgress;
        if (remaining < 35 || remaining > 450) continue;
        if (!upcoming || remaining < upcoming.progress - currentProgress) {
          upcoming = {record, progress, lateral};
        }
      }
      if (upcoming) {
        const key = upcoming.record.id + ':' + upcoming.record.limitKmh;
        if (!announcedUpcomingSpeedRef.current.has(key)) {
          announcedUpcomingSpeedRef.current.add(key);
          speakNavigation('Atenție! Urmează un sector de drum cu viteză redusă. Limita maximă pentru camion va fi de ' +
            upcoming.record.limitKmh + ' kilometri pe oră.');
        }
      }
    }

    if (!nearest) {
      if (activeSpeedLimitRef.current) {
        activeSpeedLimitRef.current = '';
        lastSpeedAlertBucketRef.current = 0;
        setActiveSpeedLimit(null);
      }
      return;
    }
    const record = nearest.record;
    const roadKey = record.roadName + ':' + record.roadType + ':' + record.limitKmh;
    if (activeSpeedLimitRef.current !== roadKey) {
      activeSpeedLimitRef.current = roadKey;
      lastSpeedAlertBucketRef.current = 0;
      setActiveSpeedLimit(record);
      speakNavigation('Ai intrat pe ' + record.roadName + '. Limita maximă de viteză pentru camion pe acest drum este ' +
        record.limitKmh + ' kilometri pe oră.');
      return;
    }
    const speed = Number(gpsSpeedKmh ?? 0);
    const excess = speed - record.limitKmh;
    if (excess < 5) {
      lastSpeedAlertBucketRef.current = 0;
      return;
    }
    const bucket = excess > 50 ? 55 : Math.floor(excess / 5) * 5;
    if (bucket > lastSpeedAlertBucketRef.current) {
      lastSpeedAlertBucketRef.current = bucket;
      if (bucket === 55) speakNavigation('Atenție! Depășești limita de viteză cu peste 50 de kilometri pe oră. Limita este ' + record.limitKmh + '.');
      else speakNavigation('Atenție! Ai depășit limita de viteză cu ' + bucket + ' kilometri pe oră. Limita este ' + record.limitKmh + '.');
    } else if (bucket < lastSpeedAlertBucketRef.current) {
      lastSpeedAlertBucketRef.current = bucket;
    }
  }, [isDriving, position, roadSpeedLimits, gpsSpeedKmh, routeCoords]);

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
      const [savedTruck, savedPlaces, savedVoice] = await Promise.all([
        AsyncStorage.getItem('truck_settings'),
        AsyncStorage.getItem('saved_destinations'),
        AsyncStorage.getItem('voice_enabled'),
      ]);
      await AsyncStorage.removeItem('here_api_key');
      if (savedTruck) setTruck({...truck, ...JSON.parse(savedTruck)});
      if (savedPlaces) setSavedDestinations(JSON.parse(savedPlaces));
      if (savedVoice !== null) setVoiceEnabled(savedVoice === 'true');
    } catch (error) {
      console.log('Eroare la încărcarea setărilor:', error);
    }
  }

  async function saveSettings() {
    try {
      await AsyncStorage.setItem('truck_settings', JSON.stringify(truck));
      await AsyncStorage.setItem('voice_enabled', voiceEnabled ? 'true' : 'false');
      Alert.alert('Succes', 'Setările camionului au fost salvate. Rutarea gratuită nu necesită cheie API.');
      setShowSettings(false);
    } catch (error) {
      Alert.alert('Eroare', 'Setările nu au putut fi salvate.');
    }
  }

  function acceptGPSFix(location: any) {
    const latitude = Number(location?.coords?.latitude);
    const longitude = Number(location?.coords?.longitude);
    const accuracy = Number(location?.coords?.accuracy);
    const fixTimestamp = Number(location?.timestamp || Date.now());
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return;
    if (Date.now() - fixTimestamp > 15000 || fixTimestamp <= lastGpsFixTimestampRef.current) return;
    // Evită salturile produse de poziții GPS slabe; nu înlocuiește poziția bună cu una imprecisă.
    if (Number.isFinite(accuracy) && accuracy > (lastGpsFixRef.current ? 45 : 65)) return;

    const coords = {latitude, longitude};
    const speed = Number(location.coords.speed);
    const speedKmh = Number.isFinite(speed) && speed >= 0 ? Math.min(160, speed * 3.6) : 0;
    lastGpsFixTimestampRef.current = fixTimestamp;
    lastGpsFixRef.current = coords;
    lastGpsSpeedRef.current = speedKmh;
    setPosition(coords);
    setGpsSpeedKmh(speedKmh);
    setGpsTimestamp(Date.now());
    const heading = Number(location.coords.heading);
    // Direcția GPS este instabilă la viteze mici; păstrăm ultima direcție validă.
    if (speedKmh > 7 && Number.isFinite(heading) && heading >= 0 && heading <= 360) {
      setGpsHeading(heading);
    }
  }

  async function requestGPS() {
    if (watchRef.current !== null) {
      Geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    lastGpsFixTimestampRef.current = 0;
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
        acceptGPSFix(location);
        if (lastGpsFixRef.current) sendMapCommand('center', lastGpsFixRef.current);
      },
      error => {
        console.log('GPS current position:', error);
        Alert.alert('Poziție camion indisponibilă', 'Activează Localizarea/GPS în telefon și permite accesul TruckNav la locație. Pentru precizie mai bună, activează Precizie ridicată și dezactivează economisirea bateriei.');
      },
      {enableHighAccuracy: true, timeout: 30000, maximumAge: 0},
    );

    watchRef.current = Geolocation.watchPosition(
      location => acceptGPSFix(location),
      error => console.log('GPS watch:', error),
      {enableHighAccuracy: true, distanceFilter: 1, interval: 1000, fastestInterval: 500, maximumAge: 0, timeout: 20000, forceRequestLocation: true, showLocationDialog: true},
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
    const latitude = Number(results[0]?.lat);
    const longitude = Number(results[0]?.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        latitude < 43 || latitude > 49 || longitude < 19 || longitude > 31) {
      throw new Error('Adresa găsită nu are coordonate GPS valide în România. Scrie localitatea și strada mai exact.');
    }
    return {latitude, longitude};
  }

  async function loadSpeedCameras(points: Coordinates[]) {

    announcedCameraStagesRef.current.clear();
    passedSpeedCamerasRef.current.clear();
    lastCameraDistancesRef.current.clear();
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


  // Locațiile publicate de CNAIR sunt localități/zone, nu coordonate exacte ale camerelor.
  // Marcajele sunt aproximative și sunt folosite doar pentru avertizare de zonă.
  async function loadRovinietaZones(points: Coordinates[]) {
    announcedRovinietaStagesRef.current.clear();
    passedRovinietaZonesRef.current.clear();
    lastRovinietaDistancesRef.current.clear();
    setRovinietaZones([]);
    if (points.length < 2) return;
    const knownPlaces = [
      'sebes','nadlac','arad','buzoesti','sanduleni','garleni','nicolae balcescu','osorhei',
      'tiha bargaului','baisa','lacu sarat','lacul sarat','baraganul','movila miresei',
      'rasnov','sercaia','timisul de sus','lunca calnicului','harman','maracineni','cuza voda',
      'soceni','mehadia','mihai vitezul','mihai viteazu','gilau','valcele','jucu','movilita',
      'sfantu gheorghe','ulmi','petresti','bratovoesti','podari','cosoveni','pielesti',
      'sendreni','vanatori','cosmesti','calugareni','dragutesti','sandominic','bac ia',
      'sacamas','fetesti','giurgeni','letcani','popricani','motca','glina','snagov',
      'moisei','balauseri','sangeorgiu de mures','vaduri','calugareni','bratasanca',
      'maneciu','albestii','barcanesti','romanesti','romanasi','decebal','vama',
      'iacobesti','draganesti vlasca','jebel','sannicolau mare','ortisoara','cataloi',
      'ionesti','budesti','calimanesti','seaca','crasna','rasesti','vulturu'
    ];
    const samples = points.filter((_, index) => index % Math.max(1, Math.floor(points.length / 30)) === 0).slice(0,30);
    const clauses = samples.map(point =>
      `node(around:4500,${point.latitude.toFixed(5)},${point.longitude.toFixed(5)})[place~"city|town|village|hamlet"][name];`
    ).join('');
    const query = `[out:json][timeout:35];(${clauses});out body;`;
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
      const data = await response.json();
      const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\\s+/g,' ').trim();
      const allowed = new Set(knownPlaces.map(normalize));
      const zones: RovinietaCameraZone[] = (data.elements || []).map((item: any) => ({
        id: String(item.id),
        latitude: Number(item.lat),
        longitude: Number(item.lon),
        label: String(item.tags?.name || 'zonă de control'),
      })).filter((item: RovinietaCameraZone) =>
        Number.isFinite(item.latitude) && Number.isFinite(item.longitude) && allowed.has(normalize(item.label))
      );
      const unique = Array.from(new Map(zones.map(item => [item.id,item])).values());
      setRovinietaZones(unique);
    } catch (error) {
      console.log('Zone de control rovinietă indisponibile:', error);
      setRovinietaZones([]);
    }
  }

  async function loadRoadSpeedLimits(points: Coordinates[]) {
    announcedUpcomingSpeedRef.current.clear();
    setRoadSpeedLimits([]);
    setActiveSpeedLimit(null);
    activeSpeedLimitRef.current = '';
    lastSpeedAlertBucketRef.current = 0;
    if (points.length < 2) return;
    const stride = Math.max(1, Math.floor(points.length / 45));
    const samples = points.filter((_, index) => index % stride === 0).slice(0, 45);
    const clauses = samples.map(point => {
      const lat = point.latitude.toFixed(5);
      const lon = point.longitude.toFixed(5);
      return `way(around:55,${lat},${lon})[highway][maxspeed];
        way(around:55,${lat},${lon})[highway][maxspeed:hgv];
        node(around:35,${lat},${lon})[maxspeed];`;
    }).join('');
    const query = `[out:json][timeout:25];(${clauses});out tags geom;`;
    try {
      const response = await fetch(OVERPASS_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'},
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
      const data = await response.json();
      const records: RoadSpeedLimit[] = (data.elements || []).map((item: any) => {
        const tags = item.tags || {};
        const limitKmh = parseSpeedLimitKmh(tags['maxspeed:hgv']) ?? parseSpeedLimitKmh(tags.maxspeed);
        const geometry = Array.isArray(item.geometry)
          ? item.geometry.map((point: any) => ({latitude: Number(point.lat), longitude: Number(point.lon)}))
              .filter((point: Coordinates) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude))
          : [{latitude: Number(item.lat), longitude: Number(item.lon)}]
              .filter((point: Coordinates) => Number.isFinite(point.latitude) && Number.isFinite(point.longitude));
        if (limitKmh === null || geometry.length === 0) return null;
        const roadName = String(tags.name || tags.ref || (tags.highway ? 'drumul de tip ' + tags.highway : 'drumul curent'));
        const compactGeometry = geometry.length > 80
          ? geometry.filter((_: Coordinates, index: number) => index % Math.ceil(geometry.length / 80) === 0)
          : geometry;
        return {
          id: String(item.type || 'way') + '-' + String(item.id),
          coordinates: compactGeometry,
          limitKmh,
          roadName,
          roadType: String(tags.highway || 'unknown'),
          source: tags['maxspeed:hgv'] ? 'maxspeed:hgv' : 'maxspeed',
        };
      }).filter((item: RoadSpeedLimit | null): item is RoadSpeedLimit => item !== null);
      const unique = Array.from(new Map(records.map(item => [item.id, item])).values());
      setRoadSpeedLimits(unique);
      setRouteSpeedLimits(unique.length
        ? [unique.length + ' segmente cu limite de viteză identificate din OpenStreetMap']
        : ['Limitele de viteză nu sunt disponibile în datele hărții pentru acest traseu']);
    } catch (error) {
      console.log('Limite de viteză OSM indisponibile:', error);
      setRoadSpeedLimits([]);
      setRouteSpeedLimits(['Limitele de viteză nu au putut fi descărcate']);
    }
  }

  async function loadRoadWarnings(points: Coordinates[]) {
    setRoadWarnings([]);
    announcedWarningsRef.current.clear();
    passedWarningsRef.current.clear();
    lastWarningDistancesRef.current.clear();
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
        node(around:65,${lat},${lon})[hgv];
        node(around:65,${lat},${lon})[maxspeed];
        node(around:65,${lat},${lon})[highway=stop];
        node(around:65,${lat},${lon})[highway=give_way];`;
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
        const raw = String(tags.traffic_sign || '').toLowerCase();
        const code = raw.replace(/[;,_ ]/g, '');
        const isSignal = tags.highway === 'traffic_signals';
        let title = 'Indicator rutier';
        let announcement = 'Atenție, peste aproximativ 100 de metri urmează un indicator rutier. Reduceți viteza și respectați semnalizarea.';
        if (isSignal) {
          title = 'Semafor';
          announcement = 'Atenție, peste aproximativ 100 de metri urmează un semafor. Reduceți viteza și respectați culoarea semaforului.';
        } else if (/giveway|yield|205|cedeazatre/.test(code) || tags.highway === 'give_way') {
          title = 'Cedează trecerea';
          announcement = 'Atenție, peste aproximativ 100 de metri urmează indicatorul Cedează trecerea. Reduceți viteza și acordați prioritate vehiculelor de pe drumul prioritar. Opriți dacă este necesar.';
        } else if (/stop|206|oprire/.test(code) || tags.highway === 'stop') {
          title = 'STOP · Oprire';
          announcement = 'Atenție, peste aproximativ 100 de metri urmează indicatorul STOP. Opriți complet camionul la marcaj sau înainte de intersecție, asigurați-vă și acordați prioritate.';
        } else if (/noentry|do_not_enter|interzis/.test(code)) {
          title = 'Acces interzis';
          announcement = 'Atenție, peste aproximativ 100 de metri urmează indicatorul Acces interzis. Nu intrați pe acel drum.';
        } else if (tags.maxheight) {
          title = 'Limitare de înălțime ' + tags.maxheight;
          announcement = 'Atenție, peste aproximativ 100 de metri este o limitare de înălțime de ' + tags.maxheight + '. Verificați înălțimea camionului înainte de a continua.';
        } else if (tags.maxweight) {
          title = 'Limitare de tonaj ' + tags.maxweight;
          announcement = 'Atenție, peste aproximativ 100 de metri este o limitare de greutate de ' + tags.maxweight + ' tone. Verificați masa camionului.';
        } else if (tags.maxwidth) {
          title = 'Limitare de lățime ' + tags.maxwidth;
          announcement = 'Atenție, peste aproximativ 100 de metri este o limitare de lățime de ' + tags.maxwidth + ' metri. Verificați lățimea camionului.';
        } else if (tags.maxspeed) {
          title = 'Limitare de viteză ' + tags.maxspeed;
          announcement = 'Atenție, peste aproximativ 100 de metri urmează limitarea de viteză ' + tags.maxspeed + '. Reduceți viteza la limita indicată.';
        } else if (tags.hgv === 'no') {
          title = 'Acces interzis camioanelor';
          announcement = 'Atenție, peste aproximativ 100 de metri urmează un indicator de acces interzis camioanelor. Nu continuați pe acel drum.';
        } else if (tags.traffic_sign) {
          title = 'Indicator ' + String(tags.traffic_sign).replace(/[_;]/g, ' ');
          announcement = 'Atenție, peste aproximativ 100 de metri urmează indicatorul ' + title + '. Reduceți viteza și respectați semnalizarea.';
        }
        return {
          id: String(item.id),
          latitude: Number(item.lat),
          longitude: Number(item.lon),
          kind: isSignal ? 'signal' as const : 'sign' as const,
          title,
          announcement,
        };
      }).filter((item: RoadWarning) => Number.isFinite(item.latitude) && Number.isFinite(item.longitude));
      const unique = Array.from(new Map(warnings.map(item => [item.id, item])).values());
      setRoadWarnings(unique);
    } catch (error) {
      console.log('Indicatoare și semafoare OSM indisponibile:', error);
      setRoadWarnings([]);
    }
  }

  async function calculateRoute(targetOverride?: Coordinates | null, preferredRouteIndex: number = 0) {
    Keyboard.dismiss();
    if (!position) {
      Alert.alert('GPS', 'Aștept poziția GPS. Verifică localizarea telefonului.');
      return;
    }
    if (!targetOverride && !destination.trim()) {
      Alert.alert('Destinație', 'Introdu destinația din România.');
      return;
    }
    if (routeRequestRef.current) return;
    routeRequestRef.current = true;
    setLoading(true);
    try {
      const target = targetOverride || await geocodeDestination(destination.trim());
      const originLat = Number(position.latitude);
      const originLon = Number(position.longitude);
      const targetLat = Number(target.latitude);
      const targetLon = Number(target.longitude);
      const validRomanianCoordinate = (lat: number, lon: number) =>
        Number.isFinite(lat) && Number.isFinite(lon) &&
        lat >= 43 && lat <= 49 && lon >= 19 && lon <= 31;
      if (!validRomanianCoordinate(originLat, originLon)) {
        throw new Error('Poziția GPS a camionului este invalidă. Apasă GPS și așteaptă localizarea corectă.');
      }
      if (!validRomanianCoordinate(targetLat, targetLon)) {
        throw new Error('Destinația nu a fost transformată în coordonate valide. Introdu localitatea și strada.');
      }
      const axleCount = Math.round(numberOrThrow(truck.axles, 'număr axe'));

      const requestBody = {
        locations: [
          {lat: originLat, lon: originLon, type: 'break'},
          {lat: targetLat, lon: targetLon, type: 'break'},
        ],
        costing: 'truck',
        alternates: 2,        costing_options: {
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
        if (Number(data?.error_code) === 130 || String(detail || '').toLowerCase().includes('failed to parse location')) {
          throw new Error('Valhalla a respins coordonatele GPS. Apasă GPS pentru actualizarea poziției camionului, apoi încearcă din nou. Dacă destinația este „Teiul Doamnei”, introdu „Șoseaua Colentina, Teiul Doamnei, București”.');
        }
        throw new Error(detail || `Serviciul gratuit Valhalla a răspuns cu HTTP ${response.status}.`);
      }

      const rawTrips = [data?.trip, ...(Array.isArray(data?.alternates) ? data.alternates.map((item: any) => item?.trip || item) : [])];
      const options = rawTrips.map((trip: any, index: number) => buildRouteOption(trip, index)).filter((option: RouteOption | null): option is RouteOption => option !== null).slice(0, 3);
      if (!options.length) throw new Error('Valhalla nu a returnat un traseu valid pentru camion.');
      setRouteOptions(options);
      const chosenIndex = Math.max(0, Math.min(options.length - 1, Math.floor(preferredRouteIndex)));
      setSelectedRouteIndex(chosenIndex);
      const chosen = options[chosenIndex];
      destinationCoordsRef.current = target;
      setRouteCoords(chosen.coords);
      setRouteSummary(chosen.summary);
      setRouteInstructions(chosen.instructions);
      setRouteSteps(chosen.steps);
      setActiveStepIndex(0);
      announcedStepRef.current = -1;
      announcedWarningsRef.current.clear();
    passedWarningsRef.current.clear();
    lastWarningDistancesRef.current.clear();
      offRouteCountRef.current = 0;
      setRouteSpeedLimits(['Se încarcă limitele de viteză pentru traseu…']);
      if (targetOverride && isDriving) speakNavigation('Traseul a fost recalculat. Continuăm navigarea.');
      setNavigation(true);
      loadSpeedCameras(chosen.coords);
      loadRovinietaZones(chosen.coords);
      loadRoadWarnings(chosen.coords);
      void loadRoadSpeedLimits(chosen.coords);
      requestAnimationFrame(() => {
        if (isDriving && position) sendMapCommand('center', position);
        else sendMapCommand('fit', chosen.coords);
      });
    } catch (error: any) {
      Alert.alert('Traseu indisponibil', error?.message || 'A apărut o eroare la calcularea traseului.');
    } finally {
      routeRequestRef.current = false;
      setLoading(false);
    }
  }

  function selectRoute(index: number) {
    const option = routeOptions[index];
    if (!option) return;
    // During an active trip, alternates calculated from the original start are behind the truck.
    // Recalculate all alternatives from the latest GPS position to the same destination.
    if (isDriving) {
      if (!position || !destinationCoordsRef.current) {
        Alert.alert('GPS indisponibil', 'Aștept poziția GPS pentru a schimba ruta în siguranță.');
        return;
      }
      if (routeRequestRef.current) return;
      void calculateRoute(destinationCoordsRef.current, index);
      return;
    }
    setSelectedRouteIndex(index);
    setRouteCoords(option.coords);
    setRouteSummary(option.summary);
    setRouteInstructions(option.instructions);
    setRouteSteps(option.steps);
    setActiveStepIndex(0);
    announcedStepRef.current = -1;
    announcedWarningsRef.current.clear();
    passedWarningsRef.current.clear();
    lastWarningDistancesRef.current.clear();
    loadSpeedCameras(option.coords);
    loadRovinietaZones(option.coords);
    loadRoadWarnings(option.coords);
    void loadRoadSpeedLimits(option.coords);
    requestAnimationFrame(() => sendMapCommand('fit', option.coords));
    if (isDriving) speakNavigation('A fost selectat ' + option.label + '.');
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
    announcedStepRef.current = -1;
    offRouteCountRef.current = 0;
    lastRouteRecalcRef.current = 0;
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
    announcedStepRef.current = -1;
    setIsDriving(false);
    setNavigation(false);
    setRouteCoords([]);
    setRouteOptions([]);
    setSelectedRouteIndex(0);
    destinationCoordsRef.current = null;
    setRouteSummary('');
    setRouteInstructions([]);
    setRouteSteps([]);
    setActiveStepIndex(0);
    setSpeedCameras([]);
    setRovinietaZones([]);
    announcedRovinietaStagesRef.current.clear();
    passedRovinietaZonesRef.current.clear();
    lastRovinietaDistancesRef.current.clear();
    setRoadWarnings([]);
    announcedWarningsRef.current.clear();
    passedWarningsRef.current.clear();
    lastWarningDistancesRef.current.clear();
    setRouteSpeedLimits([]);
    setRoadSpeedLimits([]);
    setActiveSpeedLimit(null);
    activeSpeedLimitRef.current = '';
    lastSpeedAlertBucketRef.current = 0;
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
          <Text style={styles.sectionTitle}>SUNET NAVIGARE</Text>
          <TouchableOpacity style={[styles.soundToggle, voiceEnabled ? styles.soundOn : styles.soundOff]} onPress={toggleVoice}>
            <Text style={styles.buttonText}>{voiceEnabled ? '🔊 SUNET ACTIVAT · APASĂ PENTRU OPRIRE' : '🔇 SUNET DEZACTIVAT · APASĂ PENTRU PORNIRE'}</Text>
          </TouchableOpacity>
          <Text style={styles.helpText}>Poți opri sau porni oricând indicațiile vocale. Alegerea se păstrează după închiderea aplicației.</Text>
          <TouchableOpacity style={styles.blueButton} onPress={testNavigationVoice}>
            <Text style={styles.buttonText}>🔊 TESTEAZĂ VOCEA NAVIGAȚIEI</Text>
          </TouchableOpacity>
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
              onSubmitEditing={() => calculateRoute()}
              returnKeyType="search"
            />
            <TouchableOpacity style={styles.searchButton} onPress={() => calculateRoute()} disabled={loading}>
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
            <View style={styles.navigationDirection}>
              <Text style={styles.navigationArrow}>{navigationArrow(routeSteps[activeStepIndex]?.instruction || routeInstructions[0] || '')}</Text>
              <Text style={styles.navigationInstruction} numberOfLines={2}>{routeSteps[activeStepIndex]?.instruction || routeInstructions[0] || 'Urmează traseul albastru'}</Text>
            </View>
            {activeSpeedLimit && <Text style={{color:'#ffe08a',fontSize:13,fontWeight:'bold',marginTop:4}}>LIMITĂ {activeSpeedLimit.limitKmh} km/h · VITEZĂ {Math.round(gpsSpeedKmh || 0)} km/h</Text>}
            <View style={styles.navigationBottomRow}>
              <Text style={styles.navigationMeta}>{routeSummary} · GPS</Text>
              <TouchableOpacity style={[styles.soundToggleCompact, voiceEnabled ? styles.soundOn : styles.soundOff]} onPress={toggleVoice}>
                <Text style={styles.buttonText}>{voiceEnabled ? '🔊' : '🔇'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.previewButtonCompact} onPress={exitFullScreen}>
                <Text style={styles.buttonText}>⤢</Text>
              </TouchableOpacity>
            </View>
            {routeOptions.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.routeChoicesCompact}>{routeOptions.map((option,index)=><TouchableOpacity key={option.id} onPress={()=>selectRoute(index)} style={[styles.routeChoiceCompact,{backgroundColor:selectedRouteIndex===index?'#16864A':'#34495e'}]}><Text style={styles.buttonText}>{index + 1}</Text></TouchableOpacity>)}</ScrollView>}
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
            {routeOptions.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{marginVertical:5}}>{routeOptions.map((option,index)=><TouchableOpacity key={option.id} onPress={()=>selectRoute(index)} style={{backgroundColor:selectedRouteIndex===index?'#16864A':'#34495e',padding:9,borderRadius:8,marginRight:7}}><Text style={styles.buttonText}>{option.label}</Text><Text style={{color:'#fff',fontSize:11,textAlign:'center'}}>{option.summary}</Text></TouchableOpacity>)}</ScrollView>}
            {navigation && routeSpeedLimits.length > 0 && (
              <Text style={styles.speedInfo}>{routeSpeedLimits[0]}</Text>
            )}
            {navigation && <Text style={styles.cameraInfo}>RADARE FIXE OSM: {speedCameras.length} · date comunitare, pot fi incomplete</Text>}
            {navigation && <Text style={styles.vignetteInfo}>ZONE ROvinietă: {rovinietaZones.length} localități de control identificate · avertizări aproximative, nu poziții exacte ale camerelor</Text>}
            {!navigation && <Text style={styles.vignetteInfo}>ROVINIETĂ: verifică valabilitatea înainte de plecare.</Text>}
            <View style={styles.actionRow}>
              <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={saveDestination}>
                <Text style={styles.buttonText}>☆ SALVEAZĂ</Text>
              </TouchableOpacity>
              {navigation ? (
                <TouchableOpacity style={[styles.blueButton, styles.halfButton]} onPress={startTrip}>
                  <Text style={styles.buttonText}>▶ START CURSĂ</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={[styles.greenButton, styles.halfButton]} onPress={() => calculateRoute()} disabled={loading}>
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
  navigationTop: {position: 'absolute', top: 7, left: 7, width: 230, maxWidth: '70%', backgroundColor: 'rgba(20,43,64,0.92)', padding: 5, borderRadius: 8, elevation: 8},
  navigationDirection: {flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: 6},
  navigationArrow: {color: '#fff', backgroundColor: '#1674C5', borderRadius: 7, overflow: 'hidden', width: 36, height: 36, textAlign: 'center', textAlignVertical: 'center', fontSize: 25, fontWeight: 'bold'},
  navigationInstruction: {color: '#fff', flex: 1, fontSize: 12, fontWeight: 'bold', lineHeight: 15},
  navigationBottomRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 3, gap: 4},
  navigationMeta: {color: '#8fd4ff', fontSize: 9, flex: 1, marginTop: 0},
  soundToggleCompact: {paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5},
  previewButtonCompact: {backgroundColor: '#34495e', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5},
  routeChoicesCompact: {maxHeight: 22, marginTop: 3},
  routeChoiceCompact: {minWidth: 22, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginRight: 4},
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
  soundToggle: {padding: 14, borderRadius: 9, marginBottom: 8},
  soundOn: {backgroundColor: '#16864A'},
  soundOff: {backgroundColor: '#59636d'},
  helpText: {color: '#d5e0e8', fontSize: 12, lineHeight: 18, marginBottom: 10},
  label: {color: '#fff', marginBottom: 5},
  input: {backgroundColor: '#fff', color: '#111', borderRadius: 7, paddingHorizontal: 12, marginBottom: 10, height: 46},
  instructionText: {color: '#fff', fontSize: 12, marginTop: 6, textAlign: 'center'},
  speedInfo: {color: '#ffe08a', fontSize: 10, textAlign: 'center', marginTop: 4},
  cameraInfo: {color: '#ffaaaa', fontSize: 10, textAlign: 'center', marginTop: 3},
  vignetteInfo: {color: '#d5e0e8', fontSize: 10, textAlign: 'center', marginTop: 4},
});