import React, {useEffect, useMemo, useState} from 'react';
import {View, Text, TouchableOpacity, ScrollView, StyleSheet, Alert, NativeModules} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

type Activity = 'driving' | 'break' | 'rest' | 'daily_rest' | 'weekly_rest' | 'work' | 'stop';
type Entry = {type: Activity; start: number; end: number};
type SavedState = {activity: Activity; startedAt: number; entries: Entry[]};

const STORAGE_KEY = 'trucknav_driving_times_v1';
const EMPTY_STATE: SavedState = {activity: 'rest', startedAt: Date.now(), entries: []};
const LABELS: Record<Activity, string> = {
  driving: 'CONDUS',
  break: 'PAUZĂ',
  rest: 'REPAUS',
  daily_rest: 'PAUZĂ ZILNICĂ',
  weekly_rest: 'PAUZĂ SĂPTĂMÂNALĂ',
  work: 'CIOCANELE · ALTĂ MUNCĂ',
  stop: 'OPRIRE NECLASIFICATĂ',
};

function durationText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
function startOfWeek(time: number): number {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  return d.getTime();
}
function sumDriving(entries: Entry[], from: number, to: number): number {
  return entries.reduce((sum, item) => {
    if (item.type !== 'driving') return sum;
    const start = Math.max(item.start, from);
    const end = Math.min(item.end, to);
    return sum + Math.max(0, end - start);
  }, 0);
}

export default function DrivingTimes({onBack, gpsSpeedKmh, gpsTimestamp}: {onBack: () => void; gpsSpeedKmh: number | null; gpsTimestamp: number}) {
  const [saved, setSaved] = useState<SavedState>(EMPTY_STATE);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [dddMessage, setDddMessage] = useState('Niciun fișier de card importat.');
  const [dddBusy, setDddBusy] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'automatic' | 'manual'>('automatic');
  const [cardOptionsVisible, setCardOptionsVisible] = useState(false);
  const [gpsMessage, setGpsMessage] = useState('Aștept date GPS...');
  const stationarySince = React.useRef<number | null>(null);
  const lastAutoChange = React.useRef<number>(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        const storedMode = await AsyncStorage.getItem('trucknav_recording_mode');
        if (!alive) return;
        const mode = storedMode === 'manual' ? 'manual' : 'automatic';
        setRecordingMode(mode);
        NativeModules.DrivingTracking?.setRecordingMode(mode).catch((e: any) => console.log('Mod înregistrare:', e));
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as SavedState;
            if (parsed && parsed.startedAt && Array.isArray(parsed.entries)) setSaved(parsed);
          } catch (e) { console.log('Date timpi conducere invalide:', e); }
        }
      } catch (e) {
        console.log('Încărcare timpi:', e);
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    const ticker = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; clearInterval(ticker); };
  }, []);

  useEffect(() => {
    if (loaded) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved)).catch(e => console.log('Salvare timpi:', e));
  }, [saved, loaded]);

  useEffect(() => {
    if (!loaded || !NativeModules.DrivingTracking?.getState) return;
    let alive = true;
    const syncNative = async () => {
      try {
        const native = await NativeModules.DrivingTracking.getState();
        if (!alive || !native.lastLocationTime || Date.now() - native.lastLocationTime > 120000) return;
        const nativeEntries = JSON.parse(native.history || '[]') as Entry[];
        const validEntries = nativeEntries.filter(item =>
          ['driving', 'break', 'rest', 'daily_rest', 'weekly_rest', 'work', 'stop'].includes(item.type) &&
          Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start
        );
        setSaved(previous => {
          const merged = [...previous.entries];
          validEntries.forEach(item => {
            if (!merged.some(old => old.start === item.start && old.end === item.end && old.type === item.type)) merged.push(item);
          });
          const nextActivity = ['driving', 'break', 'rest', 'daily_rest', 'weekly_rest', 'work', 'stop'].includes(native.activity) ? native.activity as Activity : previous.activity;
          const nextStarted = native.activityStarted > 0 ? native.activityStarted : previous.startedAt;
          if (merged.length === previous.entries.length && nextActivity === previous.activity && nextStarted === previous.startedAt) return previous;
          return {activity: nextActivity, startedAt: nextStarted, entries: merged.slice(-1500)};
        });
      } catch (e) { console.log('Sincronizare jurnal GPS:', e); }
    };
    syncNative();
    const timer = setInterval(syncNative, 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [loaded]);



  // GPS: peste 8 km/h = deplasare; sub 3 km/h timp de 3 minute = oprire.
  // Oprirea rămâne neclasificată până când șoferul alege pauză, repaus sau muncă.
  useEffect(() => {
    if (!loaded || recordingMode !== 'automatic' || !gpsTimestamp || now - gpsTimestamp > 30000) return;
    if (gpsSpeedKmh !== null && Number.isFinite(gpsSpeedKmh) && gpsSpeedKmh >= 8) {
      stationarySince.current = null;
      setGpsMessage(`GPS activ · ${gpsSpeedKmh.toFixed(0)} km/h`);
    } else if (gpsSpeedKmh !== null && Number.isFinite(gpsSpeedKmh) && gpsSpeedKmh < 3) {
      if (stationarySince.current === null) stationarySince.current = Date.now();
      const stoppedFor = Date.now() - stationarySince.current;
      setGpsMessage(stoppedFor >= 180000 ? 'Camion oprit · clasifică oprirea' : 'GPS activ · verific oprirea');
    } else {
      stationarySince.current = null;
      setGpsMessage('GPS activ · viteză neconcludentă');
    }
  }, [gpsSpeedKmh, gpsTimestamp, recordingMode, loaded, saved.activity, now]);


  const currentElapsed = Math.max(0, now - saved.startedAt);
  const entries = useMemo(() => {
    const cutoff = now - 15 * 24 * 60 * 60 * 1000;
    return saved.entries.filter(item => item.end > cutoff);
  }, [saved.entries, now]);

  const dailyDriving = useMemo(() => {
    let resetAt = 0;
    entries.forEach(item => {
      if (['rest', 'daily_rest', 'weekly_rest'].includes(item.type) && item.end - item.start >= 9 * 3600000) resetAt = Math.max(resetAt, item.end);
    });
    if (['rest', 'daily_rest', 'weekly_rest'].includes(saved.activity) && currentElapsed >= 9 * 3600000) resetAt = Math.max(resetAt, saved.startedAt + 9 * 3600000);
    const total = sumDriving(entries, resetAt, now);
    return total + (saved.activity === 'driving' && saved.startedAt >= resetAt ? currentElapsed : 0);
  }, [entries, saved.activity, saved.startedAt, currentElapsed, now]);

  const weekStart = startOfWeek(now);
  const thisWeek = sumDriving(entries, weekStart, now) + (saved.activity === 'driving' ? currentElapsed : 0);
  const previousWeek = sumDriving(entries, weekStart - 7 * 86400000, weekStart);
  const twoWeekTotal = thisWeek + previousWeek;

  const drivingSinceBreak = useMemo(() => {
    const chronological = [...entries];
    if (saved.activity !== 'driving') chronological.push({type: saved.activity, start: saved.startedAt, end: now});
    let lastReset = 0;
    let shortBreak = false;
    chronological.sort((a, b) => a.start - b.start);
    chronological.forEach(item => {
      if (item.type === 'break') {
        const length = item.end - item.start;
        if (length >= 45 * 60000 || (length >= 30 * 60000 && shortBreak)) {
          lastReset = item.end;
          shortBreak = false;
        } else if (length >= 15 * 60000) {
          shortBreak = true;
        }
      }
    });
    const completed = sumDriving(entries, lastReset, now);
    return completed + (saved.activity === 'driving' && saved.startedAt >= lastReset ? currentElapsed : 0);
  }, [entries, saved.activity, saved.startedAt, currentElapsed, now]);

  const todayLabel = new Date(now).toLocaleDateString('ro-RO', {weekday: 'long', day: '2-digit', month: 'long'});
  const nextBreak = Math.max(0, 4.5 * 3600000 - drivingSinceBreak);
  const dailyRemaining = Math.max(0, 9 * 3600000 - dailyDriving);
  const weeklyRemaining = Math.max(0, 56 * 3600000 - thisWeek);
  const fortnightRemaining = Math.max(0, 90 * 3600000 - twoWeekTotal);

  async function changeRecordingMode(next: 'automatic' | 'manual') {
    setRecordingMode(next);
    stationarySince.current = null;
    setGpsMessage(next === 'automatic' ? 'Detectarea automată prin GPS este activă.' : 'Mod manual: alege tu fiecare activitate.');
    try {
      await AsyncStorage.setItem('trucknav_recording_mode', next);
      await NativeModules.DrivingTracking?.setRecordingMode(next);
    } catch (e) {
      Alert.alert('Setare nesalvată', 'Modul de înregistrare nu a putut fi salvat.');
    }
  }

  function changeActivity(next: Activity) {
    if (!loaded || next === saved.activity) return;
    const end = Date.now();
    const updated: SavedState = {
      activity: next,
      startedAt: end,
      entries: saved.entries,
    };
    setSaved(updated);
    setNow(end);
    NativeModules.DrivingTracking?.setActivity(next).catch((e: any) => console.log('Sincronizare activitate GPS:', e));
    if (next === 'driving') {
      if (drivingSinceBreak >= 4.5 * 3600000) {
        Alert.alert('Pauză obligatorie', 'Ai ajuns la 4 ore și 30 de minute de condus. Ia pauza obligatorie înainte să continui.');
      } else if (dailyDriving >= 9 * 3600000) {
        Alert.alert('Limită zilnică', 'Ai atins 9 ore de condus. Extensia la 10 ore este permisă doar de cel mult două ori pe săptămână.');
      }
    }
  }

  async function importDdd() {
    if (!NativeModules.DrivingTracking?.importDdd) {
      Alert.alert('Import indisponibil', 'Funcția va fi disponibilă după instalarea noii versiuni TruckNav.');
      return;
    }
    setDddBusy(true);
    try {
      const result = await NativeModules.DrivingTracking.importDdd();
      const sizeKb = Math.max(1, Math.round(result.sizeBytes / 1024));
      setDddMessage(`${result.fileName} · ${sizeKb} KB · salvat local`);
      Alert.alert('Fișier importat', 'Fișierul .DDD a fost copiat în memoria privată TruckNav. Analiza detaliată a datelor tahografului va fi adăugată separat.');
    } catch (error: any) {
      if (error?.code !== 'DDD_CANCELLED') Alert.alert('Import eșuat', error?.message || 'Fișierul .DDD nu a putut fi importat.');
    } finally { setDddBusy(false); }
  }

  function resetData() {
    Alert.alert('Șterge evidența?', 'Această acțiune șterge timpii salvați pe acest telefon.', [
      {text: 'Renunță', style: 'cancel'},
      {text: 'Șterge', style: 'destructive', onPress: () => setSaved({...EMPTY_STATE, startedAt: Date.now(), entries: []})},
    ]);
  }

  if (!loaded) {
    return <View style={styles.container}><Text style={styles.text}>Se încarcă evidența...</Text></View>;
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.topRow}>
        <Text style={styles.title}>TIMPI DE CONDUS UE</Text>
        <TouchableOpacity style={styles.backButton} onPress={onBack}><Text style={styles.buttonText}>ÎNAPOI</Text></TouchableOpacity>
      </View>
      <Text style={styles.date}>{todayLabel}</Text>
      <Text style={styles.section}>MOD DE ÎNREGISTRARE</Text>
      <View style={styles.modeRow}>
        <TouchableOpacity style={[styles.modeButton, recordingMode === 'automatic' && styles.modeSelected]} onPress={() => changeRecordingMode('automatic')}><Text style={styles.buttonText}>AUTOMAT GPS</Text></TouchableOpacity>
        <TouchableOpacity style={[styles.modeButton, recordingMode === 'manual' && styles.modeSelected]} onPress={() => changeRecordingMode('manual')}><Text style={styles.buttonText}>MANUAL</Text></TouchableOpacity>
      </View>
      <Text style={styles.gpsStatus}>{recordingMode === 'automatic' ? gpsMessage : 'Mod manual activ · apasă activitatea de mai jos când se schimbă.'}</Text>
      <View style={styles.currentCard}>
        <Text style={styles.muted}>ACTIVITATE CURENTĂ</Text>
        <Text style={styles.currentActivity}>{LABELS[saved.activity]}</Text>
        <Text style={styles.clock}>{durationText(currentElapsed)}</Text>
        <Text style={styles.muted}>Cronometru salvat automat pe telefon</Text>
      </View>

      <Text style={styles.section}>CARD TAHOGRAF · ÎNREGISTRARE MANUALĂ</Text>
      <View style={styles.cardControls}>
        <TouchableOpacity style={[styles.cardButton, styles.cardRemovedButton]} onPress={() => setCardOptionsVisible(true)}>
          <Text style={styles.buttonText}>CARD SCOS</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.cardButton, styles.cardInsertedButton]} onPress={() => { setCardOptionsVisible(false); changeActivity('work'); }}>
          <Text style={styles.buttonText}>CARD INTRODUS · CIOCANELE</Text>
        </TouchableOpacity>
      </View>
      {cardOptionsVisible && (
        <View style={styles.cardChoicePanel}>
          <Text style={styles.cardChoiceTitle}>CARD SCOS · ALEGE ACTIVITATEA</Text>
          {(['rest', 'break', 'daily_rest', 'weekly_rest'] as Activity[]).map(type => (
            <TouchableOpacity key={type} style={[styles.cardChoiceButton, saved.activity === type && styles.activeButton]} onPress={() => { changeActivity(type); setCardOptionsVisible(false); }}>
              <Text style={styles.buttonText}>{LABELS[type]}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <Text style={styles.section}>ALTE ACTIVITĂȚI</Text>
      <View style={styles.activityGrid}>
        {(['driving', 'stop'] as Activity[]).map(type => (
          <TouchableOpacity key={type} style={[styles.activityButton, saved.activity === type && styles.activeButton, type === 'driving' && styles.driveButton]} onPress={() => changeActivity(type)}>
            <Text style={styles.buttonText}>{LABELS[type]}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.section}>LIMITE ȘI TIMP RĂMAS</Text>
      <View style={styles.metricCard}>
        <View style={styles.metricRow}><Text style={styles.metricLabel}>Până la pauza de 45 min</Text><Text style={styles.metricValue}>{durationText(nextBreak)}</Text></View>
        <View style={styles.bar}><View style={[styles.fill, {width: `${Math.min(100, drivingSinceBreak / (4.5 * 3600000) * 100)}%`, backgroundColor: '#E6A23C'}]} /></View>
        <Text style={styles.hint}>După maximum 4 h 30 min de condus: pauză 45 min sau 15 min + 30 min.</Text>
      </View>
      <View style={styles.metricCard}>
        <View style={styles.metricRow}><Text style={styles.metricLabel}>Condus zilnic (max. normal 9 h)</Text><Text style={styles.metricValue}>{durationText(dailyDriving)} / 09:00</Text></View>
        <View style={styles.bar}><View style={[styles.fill, {width: `${Math.min(100, dailyDriving / (9 * 3600000) * 100)}%` }]} /></View>
        <Text style={styles.hint}>Extindere la 10 h este permisă cel mult de două ori pe săptămână.</Text>
      </View>
      <View style={styles.metricCard}>
        <View style={styles.metricRow}><Text style={styles.metricLabel}>Săptămâna curentă (max. 56 h)</Text><Text style={styles.metricValue}>{durationText(thisWeek)} / 56:00</Text></View>
        <View style={styles.bar}><View style={[styles.fill, {width: `${Math.min(100, thisWeek / (56 * 3600000) * 100)}%` }]} /></View>
        <Text style={styles.hint}>Mai poți conduce: {durationText(weeklyRemaining)}.</Text>
      </View>
      <View style={styles.metricCard}>
        <View style={styles.metricRow}><Text style={styles.metricLabel}>Două săptămâni (max. 90 h)</Text><Text style={styles.metricValue}>{durationText(twoWeekTotal)} / 90:00</Text></View>
        <View style={styles.bar}><View style={[styles.fill, {width: `${Math.min(100, twoWeekTotal / (90 * 3600000) * 100)}%`, backgroundColor: '#D28B39'}]} /></View>
        <Text style={styles.hint}>Mai poți conduce în intervalul de două săptămâni: {durationText(fortnightRemaining)}.</Text>
      </View>
      <View style={styles.metricCard}>
        <Text style={styles.metricLabel}>Repausul înregistrat acum</Text>
        <Text style={styles.metricValue}>{['rest', 'daily_rest', 'weekly_rest'].includes(saved.activity) ? durationText(currentElapsed) : 'Nu este activ'}</Text>
        <Text style={styles.hint}>Repaus zilnic normal: 11 h. Redus: minimum 9 h, cu limitele și condițiile legale.</Text>
        <Text style={styles.hint}>Repaus săptămânal normal: 45 h. Reducerea la minimum 24 h este condiționată de compensare.</Text>
      </View>

      <Text style={styles.section}>CARD TAHOGRAF · FIȘIER .DDD</Text>
      <View style={styles.metricCard}>
        <TouchableOpacity style={styles.importButton} onPress={importDdd} disabled={dddBusy}><Text style={styles.buttonText}>{dddBusy ? 'SE IMPORTĂ...' : 'IMPORTĂ FIȘIER .DDD'}</Text></TouchableOpacity>
        <Text style={styles.hint}>{dddMessage}</Text>
        <Text style={styles.hint}>Fișierul original este păstrat local. Importul nu citește direct cardul prin NFC și nu înlocuiește descărcarea oficială din tahograf.</Text>
      </View>
      <Text style={styles.disclaimer}>IMPORTANT: GPS-ul estimează deplasarea și oprirea numai cât timp TruckNav primește actualizări de localizare. O oprire nu este automat pauză sau repaus: selectează activitatea corectă. Evidența nu înlocuiește tahograful și nu este document oficial pentru control.</Text>
      <TouchableOpacity style={styles.clearButton} onPress={resetData}><Text style={styles.buttonText}>ȘTERGE EVIDENȚA LOCALĂ</Text></TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#101820'},
  content: {padding: 14, paddingBottom: 30},
  topRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'},
  title: {color: '#fff', fontSize: 18, fontWeight: 'bold'},
  backButton: {backgroundColor: '#34495e', padding: 10, borderRadius: 7},
  buttonText: {color: '#fff', fontWeight: 'bold', textAlign: 'center', fontSize: 12},
  date: {color: '#b8c8d6', marginTop: 6, marginBottom: 10, textTransform: 'capitalize'},
  modeRow: {flexDirection: 'row', gap: 8, marginBottom: 5},
  modeButton: {flex: 1, backgroundColor: '#34495e', padding: 13, borderRadius: 8},
  modeSelected: {backgroundColor: '#1767A5', borderWidth: 2, borderColor: '#43D17D'},
  gpsStatus: {color: '#8fd4ff', fontSize: 12, textAlign: 'center', marginBottom: 8},
  importButton: {backgroundColor: '#1767A5', padding: 13, borderRadius: 8},
  currentCard: {backgroundColor: '#203448', borderRadius: 12, padding: 18, alignItems: 'center'},
  muted: {color: '#c4d2df', fontSize: 11, fontWeight: 'bold'},
  currentActivity: {color: '#43D17D', fontSize: 21, fontWeight: 'bold', marginTop: 7},
  clock: {color: '#fff', fontSize: 42, fontWeight: 'bold', fontVariant: ['tabular-nums'], marginVertical: 5},
  section: {color: '#43D17D', fontSize: 14, fontWeight: 'bold', marginTop: 18, marginBottom: 8},
  activityGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  cardControls: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  cardButton: {flexGrow: 1, minWidth: '46%', padding: 14, borderRadius: 9, justifyContent: 'center', minHeight: 54},
  cardRemovedButton: {backgroundColor: '#9B6A20'},
  cardInsertedButton: {backgroundColor: '#1767A5'},
  cardChoicePanel: {backgroundColor: '#203448', borderRadius: 10, padding: 12, marginTop: 9, gap: 8},
  cardChoiceTitle: {color: '#43D17D', fontWeight: 'bold', fontSize: 13, marginBottom: 3},
  cardChoiceButton: {backgroundColor: '#34495e', padding: 13, borderRadius: 8},
  activityButton: {width: '48%', backgroundColor: '#34495e', padding: 14, borderRadius: 8, minHeight: 48, justifyContent: 'center'},
  activeButton: {borderWidth: 2, borderColor: '#43D17D'},
  driveButton: {backgroundColor: '#1767A5'},
  metricCard: {backgroundColor: '#203448', borderRadius: 9, padding: 12, marginBottom: 8},
  metricRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8},
  metricLabel: {color: '#fff', fontWeight: 'bold', flex: 1, fontSize: 12},
  metricValue: {color: '#8fd4ff', fontWeight: 'bold', fontSize: 15, fontVariant: ['tabular-nums']},
  bar: {height: 8, backgroundColor: '#0d1923', borderRadius: 5, marginTop: 9, overflow: 'hidden'},
  fill: {height: 8, backgroundColor: '#43D17D', borderRadius: 5},
  hint: {color: '#c4d2df', fontSize: 11, marginTop: 7, lineHeight: 16},
  text: {color: '#fff'},
  disclaimer: {color: '#ffd27a', fontSize: 11, lineHeight: 17, marginTop: 10},
  clearButton: {backgroundColor: '#9e3030', padding: 12, borderRadius: 8, marginTop: 14},
});
