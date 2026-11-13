// An in-memory keychain with the part of expo-secure-store the app uses.
const store = new Map<string, string>();

export const getItemAsync = (key: string): Promise<string | null> =>
  Promise.resolve(store.get(key) ?? null);

export const setItemAsync = (key: string, value: string): Promise<void> => {
  store.set(key, value);

  return Promise.resolve();
};

export const deleteItemAsync = (key: string): Promise<void> => {
  store.delete(key);

  return Promise.resolve();
};
