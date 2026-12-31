// What React Native reads from native as `resolveAssetSource` loads. A test
// that imports `native/Screens.ts` imports this file before it.
const modules: Record<string, object> = {
  SourceCode: {
    getConstants: () => ({ scriptURL: "file:///app/main.jsbundle" }),
  },
  DeviceInfo: {
    getConstants: () => ({
      Dimensions: {
        screen: { fontScale: 1, height: 844, scale: 3, width: 390 },
        window: { fontScale: 1, height: 844, scale: 3, width: 390 },
      },
    }),
  },
  UIManager: { getConstants: () => ({}) },
};

const PROXY = "__turboModuleProxy";
const proxy = Reflect.get(globalThis, PROXY) as (name: string) => object | null;

Reflect.set(
  globalThis,
  PROXY,
  (name: string) => proxy(name) ?? modules[name] ?? null
);
