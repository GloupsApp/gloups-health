import type { PhotoFiles } from "@/queue/store";

/** The phone's files, kept in memory, for the photo queue. */
export const memoryFiles = (): PhotoFiles => {
  const files = new Map<string, string>();

  return {
    deleteAsync: (uri) => {
      files.delete(uri);

      return Promise.resolve();
    },
    cacheDirectory: "file:///cache/",
    documentDirectory: "file:///docs/",
    makeDirectoryAsync: () => Promise.resolve(),
    readAsStringAsync: (uri) => {
      const data = files.get(uri);

      return data === undefined
        ? Promise.reject(new Error(`No file at ${uri}`))
        : Promise.resolve(data);
    },
    writeAsStringAsync: (uri, data) => {
      files.set(uri, data);

      return Promise.resolve();
    },
  };
};
