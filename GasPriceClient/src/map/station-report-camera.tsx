import * as ImagePicker from 'expo-image-picker';

export type CameraPhoto = { uri: string; width: number; height: number; file?: File };

export async function takeStationPhoto(): Promise<CameraPhoto | undefined> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('camera_permission');
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
  return result.assets?.[0];
}

// The native camera opens through the system image picker.
export function WebStationCamera(_props: {
  onPhoto(photo: CameraPhoto): void; onClose(): void;
}) {
  return null;
}
