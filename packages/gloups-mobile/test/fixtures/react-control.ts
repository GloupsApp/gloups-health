// The bundle check's own control: importing React Native's entry brings React
// in, and Sentry's brings its JavaScript, so a check that finds none in this
// file's bundle is broken.
import * as Sentry from "@sentry/react-native";
import * as ReactNative from "react-native";

export const { AppRegistry } = ReactNative;
export const { init } = Sentry;
