// The bundle check's own control: importing React Native's entry brings React
// in, so a check that finds none in this file's bundle is broken.
import * as ReactNative from "react-native";

export const { AppRegistry } = ReactNative;
