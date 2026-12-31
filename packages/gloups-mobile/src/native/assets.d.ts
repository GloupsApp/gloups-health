// Resolves a picture's id for a native view the kit's `Image` does not draw.

declare module "react-native/Libraries/Image/resolveAssetSource" {
  const resolveAssetSource: (asset: unknown) => object | null;
  export default resolveAssetSource;
}
