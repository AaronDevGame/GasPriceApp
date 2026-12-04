import { randomUUID } from 'expo-crypto';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { fuelPriceColors as colors } from '@/fuel/fuel-price-colors';

import { fuelGrades, readStationPhoto, stationReportError, submitStationReport, type ReportPrice } from './station-report-api';
import { takeStationPhoto, WebStationCamera, type CameraPhoto } from './station-report-camera';
import type { Station } from './stations';

type Grade = ReportPrice['fuelGrade'];
type Fields = Partial<Record<Grade, string>>;
const philippineOffset = 8 * 60 * 60_000;

function observedNow() {
  return new Date(Date.now() + philippineOffset).toISOString().slice(0, 16).replace('T', ' ');
}

function observation(value: string) {
  const wallTime = value.trim();
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(wallTime)) return;
  const date = new Date(wallTime.replace(' ', 'T') + ':00+08:00');
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now() + 5 * 60_000 ||
      date.getTime() < Date.now() - 90 * 24 * 60 * 60_000 ||
      new Date(date.getTime() + philippineOffset).toISOString().slice(0, 16).replace('T', ' ') !== wallTime) return;
  return date.toISOString();
}

async function photoForm(asset: CameraPhoto) {
  const objectUri = asset.file && !asset.uri ? URL.createObjectURL(asset.file) : undefined;
  const context = ImageManipulator.manipulate(objectUri ?? asset.uri);
  try {
    const longest = Math.max(asset.width, asset.height);
    if (longest > 2600) context.resize(asset.width >= asset.height ? { width: 2600 } : { height: 2600 });
    const image = await context.renderAsync();
    try {
      const { uri } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
      const data = new FormData();
      if (Platform.OS === 'web') {
        const blob = await (await fetch(uri)).blob();
        data.append('image', blob, 'station-price.jpg');
      } else {
        // React Native FormData accepts a local file descriptor in place of a browser Blob.
        data.append('image', { uri, name: 'station-price.jpg', type: 'image/jpeg' } as unknown as Blob);
      }
      return { data, uri };
    } finally {
      image.release();
    }
  } finally {
    context.release();
    if (objectUri) URL.revokeObjectURL(objectUri);
  }
}

function Action({ label, onPress, primary, disabled, link }: {
  label: string; onPress(): void; primary?: boolean; disabled?: boolean; link?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[styles.button, primary && styles.primary, link && styles.linkButton, disabled && styles.disabled]}>
    <Text style={[styles.buttonLabel, primary && styles.primaryLabel]}>{label}</Text>
  </Pressable>;
}

export function StationReportForm({ station, close }: { station: Station; close(): void }) {
  const [step, setStep] = useState<'choose' | 'camera' | 'edit' | 'sent'>('choose');
  const [fields, setFields] = useState<Fields>({});
  const [observedAt, setObservedAt] = useState(observedNow);
  const [draft, setDraft] = useState<{ evidenceId: string; uri: string; hasSuggestions: boolean }>();
  const [busy, setBusy] = useState<'photo' | 'submit'>();
  const [error, setError] = useState('');
  const pending = useRef(false);
  const requestId = useRef<string | undefined>(undefined);
  const startedAt = useRef(0);

  const lock = () => {
    if (pending.current) return false;
    pending.current = true;
    return true;
  };

  async function readPhoto(asset: CameraPhoto) {
    setStep('edit');
    setBusy('photo');
    setDraft(undefined);
    setFields({});
    setObservedAt(observedNow());
    requestId.current = undefined;
    setError('');
    try {
      const { data, uri } = await photoForm(asset);
      const result = await readStationPhoto(data);
      setDraft({ evidenceId: result.evidenceId, uri, hasSuggestions: result.suggestedPrices.length > 0 });
      setFields(Object.fromEntries(result.suggestedPrices.map(price => [price.fuelGrade, price.pricePerLiter.toFixed(2)])));
    } catch (failure) {
      setError(stationReportError(failure, true));
    } finally {
      setBusy(undefined);
    }
  }

  async function selectPhoto(camera: boolean) {
    if (Platform.OS === 'web' && camera) {
      startedAt.current++;
      setError('');
      setStep('camera');
      return;
    }
    // Some browsers never settle the picker on cancel, so keep the entry controls usable on web.
    if (Platform.OS !== 'web' && !lock()) return;
    const selection = ++startedAt.current;
    setError('');
    try {
      const asset = camera ? await takeStationPhoto()
        : (await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 })).assets?.[0];
      if (asset && selection === startedAt.current) {
        pending.current = true;
        await readPhoto(asset);
      }
    } catch (failure) {
      setError(failure instanceof Error && failure.message === 'camera_permission'
        ? 'Allow camera access or choose a photo from your gallery.'
        : 'Could not open the photo picker.');
    } finally {
      if (selection === startedAt.current) pending.current = false;
    }
  }

  async function submit() {
    const time = observation(observedAt);
    if (!time) { setError('Enter the observation time in Philippine time using YYYY-MM-DD HH:MM.'); return; }

    const prices: ReportPrice[] = [];
    for (const { fuelGrade, label } of fuelGrades) {
      const value = fields[fuelGrade]?.trim().replace(',', '.');
      if (!value) continue;
      const price = Number(value);
      if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(value) || price < 1 || price > 500) {
        setError(`Enter a valid price per liter for ${label}.`);
        return;
      }
      prices.push({ fuelGrade, pricePerLiter: price });
    }
    if (!prices.length) { setError('Enter at least one price.'); return; }
    if (!lock()) return;
    setError('');
    setBusy('submit');
    try {
      requestId.current ??= randomUUID();
      await submitStationReport({
        stationId: station.id, observedAt: time, prices, evidenceId: draft?.evidenceId, submissionId: requestId.current,
      });
      setStep('sent');
    } catch (failure) {
      setError(stationReportError(failure));
    } finally {
      setBusy(undefined);
      pending.current = false;
    }
  }

  function chooseAgain() {
    startedAt.current++;
    requestId.current = undefined;
    setError('');
    setDraft(undefined);
    setFields({});
    setStep('choose');
  }

  function leave() {
    if (busy) return;
    startedAt.current++;
    close();
  }

  return <Modal visible transparent animationType="fade" onRequestClose={leave}>
    <View style={styles.backdrop}>
      <View style={styles.dialog} accessibilityViewIsModal>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>Submit price</Text>
          <Action label="Close" onPress={leave} disabled={!!busy} link />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <Text style={styles.station}>{station.name}</Text>
          {step === 'choose' && <>
            <Action label="Take photo" onPress={() => void selectPhoto(true)} />
            <Action label="Choose from gallery" onPress={() => void selectPhoto(false)} />
            <Action label="Enter manually" onPress={() => {
              startedAt.current++;
              pending.current = false;
              setError('');
              setObservedAt(observedNow());
              setStep('edit');
            }} />
          </>}
          {step === 'camera' && <WebStationCamera onClose={chooseAgain} onPhoto={asset => {
            if (!lock()) return;
            void readPhoto(asset).finally(() => { pending.current = false; });
          }} />}
          {step === 'edit' && <>
            {draft && <>
              <Image source={draft.uri} style={styles.photo} contentFit="contain" accessibilityLabel="Price photo" />
              <Text style={styles.hint} accessibilityLiveRegion="polite">
                {draft.hasSuggestions ? 'Check the suggested prices against your photo.'
                  : 'Photo attached. No prices could be matched to a fuel grade. Enter the prices manually.'}
              </Text>
            </>}
            {busy === 'photo' ? <View style={styles.progress} accessibilityLiveRegion="polite">
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.hint}>Reading photo…</Text>
            </View> : <>
              {fuelGrades.map(({ fuelGrade, label }) => <View key={fuelGrade} style={styles.field}>
                <Text style={styles.label}>{label} · ₱/L</Text>
                <TextInput accessibilityLabel={label + ' price per liter'} style={styles.input} keyboardType="decimal-pad"
                  maxLength={8} editable={!busy} placeholder="—" placeholderTextColor="#A5B2C4"
                  value={fields[fuelGrade] ?? ''} onChangeText={value => {
                    requestId.current = undefined;
                    setFields(previous => ({ ...previous, [fuelGrade]: value }));
                  }} />
              </View>)}
              <View style={styles.field}>
                <Text style={styles.label}>Observed time · Philippine time</Text>
                <TextInput accessibilityLabel="Observed time in Philippine time" style={styles.input} editable={!busy}
                  placeholder="YYYY-MM-DD HH:MM" placeholderTextColor="#A5B2C4" maxLength={16}
                  value={observedAt} onChangeText={value => { requestId.current = undefined; setObservedAt(value); }} />
              </View>
              <View style={styles.actions}>
                <Action label="Change method" onPress={chooseAgain} disabled={!!busy} link />
                <Action label={busy ? 'Submitting…' : 'Submit report'} onPress={() => void submit()} disabled={!!busy} primary />
              </View>
            </>}
          </>}
          {step === 'sent' && <>
            <Text accessibilityLiveRegion="polite" style={styles.label}>Report submitted for review.</Text>
            <Action label="Done" onPress={close} primary />
          </>}
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#000A', alignItems: 'center', justifyContent: 'center', padding: 16 },
  dialog: { width: '100%', maxWidth: 440, maxHeight: '88%', borderRadius: 14,
    backgroundColor: '#161F2A', borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingLeft: 16, paddingRight: 8, borderBottomWidth: 1, borderColor: colors.border },
  title: { fontSize: 20, fontWeight: '700', color: '#F0F4FA' },
  content: { padding: 16, gap: 10 },
  station: { fontSize: 15, color: '#F0F4FA', fontWeight: '600' },
  hint: { color: '#C6D2E1', fontSize: 13 },
  label: { color: '#E3EDF8', fontSize: 14 },
  error: { color: '#FFB6A9', fontSize: 13 },
  field: { gap: 4 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, minHeight: 44,
    color: '#F0F4FA', backgroundColor: '#101720', fontSize: 15 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 8,
    backgroundColor: colors.raised, paddingHorizontal: 12 },
  buttonLabel: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  linkButton: { backgroundColor: 'transparent' },
  primary: { backgroundColor: colors.accent },
  primaryLabel: { color: '#102847' },
  disabled: { opacity: 0.65 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  photo: { height: 120, borderRadius: 8, backgroundColor: '#101720' },
});
