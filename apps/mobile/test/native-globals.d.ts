// The unit tests run native auth code in Bun with web fetch types. Keep the
// native build flag without importing React Native's conflicting fetch globals.
declare const __DEV__: boolean;
