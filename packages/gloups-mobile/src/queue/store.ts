import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";

import type { PendingEntry, QueueStore } from "./pending";

const KEY = "gloups.pendingQueue";

/** The part of the phone's file system the queue keeps photos in. */
export interface PhotoFiles {
  cacheDirectory: string | null;
  documentDirectory: string | null;
  makeDirectoryAsync: typeof FileSystem.makeDirectoryAsync;
  writeAsStringAsync: typeof FileSystem.writeAsStringAsync;
  readAsStringAsync: typeof FileSystem.readAsStringAsync;
  deleteAsync: typeof FileSystem.deleteAsync;
}

let files: PhotoFiles = FileSystem;

/** Tests keep photos in memory; the app keeps the phone's files. */
export const setPhotoFiles = (next: PhotoFiles): void => {
  files = next;
};

/**
 * Photos wait as files: a list holding megabytes of base64 outgrows what
 * Android reads back from one key, and rewriting it blocks the JS thread.
 */
const directory = (): string => `${files.documentDirectory}pending/`;

/** Writes a waiting photo to its own file and returns where it is. */
export const keepPhoto = async (
  id: string,
  base64: string
): Promise<string> => {
  await files
    .makeDirectoryAsync(directory(), { intermediates: true })
    .catch(() => {
      // Already there; a real failure shows on the write below.
    });
  const uri = `${directory()}${id}.jpg`;
  await files.writeAsStringAsync(uri, base64, {
    encoding: "base64",
  });

  return uri;
};

export const readPhoto = (entry: PendingEntry): Promise<string> =>
  files.readAsStringAsync(entry.payload, {
    encoding: "base64",
  });

/** Every waiting photo, for an account being erased. */
export const removePhotos = async (): Promise<void> => {
  await files.deleteAsync(directory(), { idempotent: true });
};

/** Where the camera, the picker and what makes a photo smaller leave their files. */
const CAMERA_FOLDERS = [
  "Camera",
  "DepthCamera",
  "ImagePicker",
  "ImageManipulator",
] as const;

/**
 * The originals of the plates. Nothing reads them once a photo is prepared, and
 * the phone keeps a cache for as long as it has room.
 */
export const removeCameraPhotos = async (): Promise<void> => {
  await Promise.all(
    CAMERA_FOLDERS.map((folder) =>
      files
        .deleteAsync(`${files.cacheDirectory}${folder}/`, { idempotent: true })
        .catch(() => {
          // The next one who leaves the camera tries again.
        })
    )
  );
};

export const asyncStorageQueue: QueueStore = {
  read: async () => {
    let entries: PendingEntry[];

    try {
      const raw = await AsyncStorage.getItem(KEY);
      // SAFETY: only this store writes the key, always a PendingEntry list;
      // unparsable text falls to the catch below.
      entries = raw === null ? [] : (JSON.parse(raw) as PendingEntry[]);
    } catch {
      // A corrupt queue is worse than an empty one: start over rather than
      // wedging every launch.
      return [];
    }

    // Queues written before photos moved to files still hold the base64 inline.
    const inline = entries.filter(
      (entry) => entry.kind === "photo" && !entry.payload.startsWith("file:")
    );

    if (inline.length === 0) {
      return entries;
    }

    const moved = await Promise.all(
      entries.map(async (entry) =>
        inline.includes(entry)
          ? { ...entry, payload: await keepPhoto(entry.id, entry.payload) }
          : entry
      )
    );

    await AsyncStorage.setItem(KEY, JSON.stringify(moved));

    return moved;
  },
  release: async (entry) => {
    if (entry.kind === "photo") {
      await files.deleteAsync(entry.payload, { idempotent: true }).catch(() => {
        // A photo that cannot be removed only takes space; the entry is gone.
      });
    }
  },
  write: async (entries) => {
    await AsyncStorage.setItem(KEY, JSON.stringify(entries));
  },
};
