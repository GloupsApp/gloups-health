// An in-memory AsyncStorage with the part of its API the app uses.
const store = new Map<string, string>();

const getItem = (key: string): Promise<string | null> =>
  Promise.resolve(store.get(key) ?? null);

const getMany = (keys: string[]): Promise<Record<string, string | null>> =>
  Promise.resolve(
    Object.fromEntries(keys.map((key) => [key, store.get(key) ?? null]))
  );

const setItem = (key: string, value: string): Promise<void> => {
  store.set(key, value);

  return Promise.resolve();
};

const setMany = (entries: Record<string, string>): Promise<void> => {
  for (const [key, value] of Object.entries(entries)) {
    store.set(key, value);
  }

  return Promise.resolve();
};

const removeItem = (key: string): Promise<void> => {
  store.delete(key);

  return Promise.resolve();
};

const removeMany = (keys: string[]): Promise<void> => {
  for (const key of keys) {
    store.delete(key);
  }

  return Promise.resolve();
};

const getAllKeys = (): Promise<string[]> => Promise.resolve([...store.keys()]);

const AsyncStorage = {
  getAllKeys,
  getItem,
  getMany,
  removeItem,
  removeMany,
  setItem,
  setMany,
};

export {
  getAllKeys,
  getItem,
  getMany,
  removeItem,
  removeMany,
  setItem,
  setMany,
};

export default AsyncStorage;
