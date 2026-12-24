import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import type { PendingEntry, QueueStore } from './pending';

const KEY = 'gloups.pendingQueue';

/**
 * Photos wait as files: a list holding megabytes of base64 outgrows what
 * Android reads back from one key, and rewriting it blocks the JS thread.
 */
const DIRECTORY = `${FileSystem.documentDirectory}pending/`;

/** Writes a waiting photo to its own file and returns where it is. */
export async function keepPhoto(id: string, base64: string): Promise<string> {
  await FileSystem.makeDirectoryAsync(DIRECTORY, { intermediates: true }).catch(() => undefined);
  const uri = `${DIRECTORY}${id}.jpg`;
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}

export function readPhoto(entry: PendingEntry): Promise<string> {
  return FileSystem.readAsStringAsync(entry.payload, { encoding: FileSystem.EncodingType.Base64 });
}

/** Every waiting photo, for an account being erased. */
export async function removePhotos(): Promise<void> {
  await FileSystem.deleteAsync(DIRECTORY, { idempotent: true });
}

/** Where the camera, the picker and what makes a photo smaller leave their files. */
const CAMERA_FOLDERS = ['Camera', 'DepthCamera', 'ImagePicker', 'ImageManipulator'];

/**
 * The originals of the plates. Nothing reads them once a photo is prepared, and
 * the phone keeps a cache for as long as it has room.
 */
export async function removeCameraPhotos(): Promise<void> {
  await Promise.all(
    CAMERA_FOLDERS.map((folder) =>
      FileSystem.deleteAsync(`${FileSystem.cacheDirectory}${folder}/`, { idempotent: true }).catch(() => undefined),
    ),
  );
}

export const asyncStorageQueue: QueueStore = {
  read: async () => {
    let entries: PendingEntry[];
    try {
      const raw = await AsyncStorage.getItem(KEY);
      entries = raw === null ? [] : (JSON.parse(raw) as PendingEntry[]);
    } catch {
      // A corrupt queue is worse than an empty one: start over rather than
      // wedging every launch.
      return [];
    }

    // Queues written before photos moved to files still hold the base64 inline.
    const inline = entries.filter((entry) => entry.kind === 'photo' && !entry.payload.startsWith('file:'));
    if (inline.length === 0) return entries;

    const moved = await Promise.all(
      entries.map(async (entry) =>
        inline.includes(entry) ? { ...entry, payload: await keepPhoto(entry.id, entry.payload) } : entry,
      ),
    );
    await AsyncStorage.setItem(KEY, JSON.stringify(moved));
    return moved;
  },
  write: async (entries) => {
    await AsyncStorage.setItem(KEY, JSON.stringify(entries));
  },
  release: async (entry) => {
    if (entry.kind === 'photo') await FileSystem.deleteAsync(entry.payload, { idempotent: true }).catch(() => undefined);
  },
};
