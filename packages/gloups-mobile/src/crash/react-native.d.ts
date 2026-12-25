// The React Native file the crash reports read stacks with, which ships no types.

declare module "react-native/Libraries/Core/Devtools/parseHermesStack" {
  export interface HermesFrame {
    readonly type: "FRAME";
    readonly functionName: string;
    readonly location:
      | { readonly type: "NATIVE" }
      | {
          readonly type: "SOURCE";
          readonly sourceUrl: string;
          readonly line1Based: number;
          readonly column1Based: number;
        }
      | {
          readonly type: "BYTECODE" | "INTERNAL_BYTECODE";
          readonly sourceUrl: string;
          readonly line1Based: number;
          readonly virtualOffset0Based: number;
        };
  }

  export default function parseHermesStack(stack: string): {
    readonly entries: readonly (
      | HermesFrame
      | { readonly type: "SKIPPED"; readonly count: number }
    )[];
  };
}
