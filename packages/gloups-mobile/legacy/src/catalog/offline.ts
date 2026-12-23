import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import { getLocales } from "expo-localization";
import { openDatabaseAsync } from "expo-sqlite";

import { apiFetch, authHeaders, streamPath } from "@/api/client";

import { createOfflineCatalog } from "./offline-catalog";
import type { Delta, OfflineManifest } from "./offline-catalog";

// Imported by the screens and stores from here, on the real catalogue.
export { OFFLINE_COUNTRIES } from "./offline-catalog";

export type {
  OfflineCountry,
  OfflineManifest,
  OfflineState,
} from "./offline-catalog";

/** None without the native module, as in tests. */
const phoneRegion = (): string | null => {
  try {
    return getLocales()[0]?.regionCode ?? null;
  } catch {
    return null;
  }
};

/** The catalogue on the phone, on its real files, storage and API. */
export const {
  applyDelta,
  downloadCatalog,
  fetchManifest,
  lookupOffline,
  offlineState,
  removeCatalog,
  searchOffline,
  suggestedCountry,
} = createOfflineCatalog({
  authHeaders,
  fetchDelta: (path) => apiFetch<Delta>(path),
  fetchManifest: (path) => apiFetch<OfflineManifest>(path),
  files: FileSystem,
  openDatabaseAsync,
  phoneRegion,
  storage: AsyncStorage,
  streamPath,
});
