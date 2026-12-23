// The React Native files the app reaches into, which ship no types.

declare module "react-native/Libraries/TurboModule/TurboModuleRegistry" {
  export function get<Module extends object>(name: string): Module | null;
}
