// Metro turns an imported image into an asset reference React Native can draw.
declare module "*.png" {
  import type { ImageSourcePropType } from "react-native";

  const value: ImageSourcePropType;
  export default value;
}
