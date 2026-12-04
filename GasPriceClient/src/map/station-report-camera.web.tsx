import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export type CameraPhoto = { uri: string; width: number; height: number; file?: File };

export async function takeStationPhoto(): Promise<CameraPhoto | undefined> {
  return undefined;
}

export function WebStationCamera({ onPhoto, onClose }: {
  onPhoto(photo: CameraPhoto): void; onClose(): void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } }, audio: false,
        });
        if (!active || !video.current) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        if (active) setReady(true);
      } catch {
        stream?.getTracks().forEach(track => track.stop());
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
      stream?.getTracks().forEach(track => track.stop());
    };
  }, []);

  function capture() {
    const element = video.current;
    if (capturing || !element?.videoWidth || !element.videoHeight) return;
    const scale = Math.min(1, 2600 / Math.max(element.videoWidth, element.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(element.videoWidth * scale);
    canvas.height = Math.round(element.videoHeight * scale);
    const drawing = canvas.getContext('2d');
    if (!drawing) { setFailed(true); return; }
    setCapturing(true);
    drawing.drawImage(element, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) { setFailed(true); setCapturing(false); return; }
      onPhoto({
        uri: '', width: canvas.width, height: canvas.height,
        file: new File([blob], 'station-price.jpg', { type: 'image/jpeg' }),
      });
    }, 'image/jpeg', 0.9);
  }

  return <View style={styles.panel}>
    <video ref={video} aria-label="Camera preview" autoPlay playsInline muted
      style={{ width: '100%', maxHeight: 320, backgroundColor: '#000', display: failed ? 'none' : 'block' }} />
    {failed && <Text accessibilityRole="alert" style={styles.message}>Camera unavailable. You can choose a photo or enter prices manually.</Text>}
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}><Text style={styles.message}>Back</Text></Pressable>
      {!failed && <Pressable accessibilityRole="button" disabled={!ready || capturing}
        onPress={capture} style={[styles.button, (!ready || capturing) && styles.disabled]}>
        <Text style={styles.message}>Use photo</Text>
      </Pressable>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  panel: { gap: 12 },
  actions: { flexDirection: 'row', gap: 10 },
  button: { padding: 12, borderRadius: 8, backgroundColor: '#26394F' },
  message: { color: '#EBF2FA', fontWeight: '600' },
  disabled: { opacity: 0.55 },
});
