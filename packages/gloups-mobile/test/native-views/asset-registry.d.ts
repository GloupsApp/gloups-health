declare module "react-native/asset-registry" {
  export const registerAsset: (asset: {
    readonly hash: string;
    readonly height: number;
    readonly httpServerLocation: string;
    readonly name: string;
    readonly scales: readonly number[];
    readonly type: string;
    readonly width: number;
  }) => number;
}
