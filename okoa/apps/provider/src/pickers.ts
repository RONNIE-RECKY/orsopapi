import { ACCEPTED_UPLOAD_MIME_TYPES, MAX_UPLOAD_BYTES, type UploadMimeType } from '@okoa/shared';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import type { PickedFile } from './api';

export type PickSource = 'camera' | 'library' | 'file';

const EXTENSION_MIME: Record<string, UploadMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  pdf: 'application/pdf',
};

function resolveMime(mime: string | null | undefined, name: string): UploadMimeType | null {
  const normalized = mime === 'image/jpg' ? 'image/jpeg' : mime;
  if (normalized && (ACCEPTED_UPLOAD_MIME_TYPES as readonly string[]).includes(normalized)) {
    return normalized as UploadMimeType;
  }
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_MIME[ext] ?? null;
}

async function sizeOf(uri: string, known?: number | null) {
  if (known) return known;
  return (await (await fetch(uri)).blob()).size;
}

/**
 * Lets the provider pick a photo or PDF and returns it ready for upload, or null
 * when they back out. Throws with a message fit to show when the file is unusable.
 */
export async function pickFile(source: PickSource, baseName: string): Promise<PickedFile | null> {
  let uri: string;
  let name: string;
  let mime: string | null | undefined;
  let size: number | null | undefined;

  if (source === 'file') {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/jpeg', 'image/png'],
      copyToCacheDirectory: true,
      multiple: false,
    });
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return null;
    ({ uri, name, mimeType: mime, size } = asset);
  } else {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) throw new Error('Allow camera access in Settings to take a photo.');
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, exif: false };
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return null;
    uri = asset.uri;
    name = asset.fileName ?? `${baseName}.jpg`;
    mime = asset.mimeType;
    size = asset.fileSize;
  }

  const mimeType = resolveMime(mime, name);
  if (!mimeType) throw new Error('Use a photo (JPG or PNG) or a PDF.');
  const bytes = await sizeOf(uri, size);
  if (bytes > MAX_UPLOAD_BYTES) throw new Error('That file is larger than 10 MB. Try a smaller photo or scan.');
  return { uri, name, mimeType, size: bytes };
}
