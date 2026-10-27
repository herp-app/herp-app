import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * @file Expo app config: name, bundle id, iOS ATS and Android cleartext rules per build variant
 * (APP_VARIANT), plus the camera, image picker, document scanner, splash, secure-store and
 * network-security plugins. The camera plugins share one camera permission text.
 */

/**
 * Build variants (notes/MOBILE_SHELL_PLAN.md §2):
 * - `APP_VARIANT=development`: "herp dev", id app.herp.mobile.dev, local networking / cleartext allowed.
 * - anything else: "herp", id app.herp.mobile, https only.
 * Both bundle ids are placeholders until a paid Apple developer account exists.
 */
const IS_DEV_VARIANT = process.env.APP_VARIANT === "development";

const APP_ID = IS_DEV_VARIANT ? "app.herp.mobile.dev" : "app.herp.mobile";
const APP_NAME = IS_DEV_VARIANT ? "herp dev" : "herp";
const BACKGROUND = "#000000";

/**
 * The one camera permission text (iOS `NSCameraUsageDescription`): expo-camera, expo-image-picker
 * and the document scanner each write it, so they must all write the same sentence.
 */
const CAMERA_PERMISSION = "herp uses the camera to scan connection codes, herp codes and barcodes, and to take photos and scan documents for tasks.";

// The top-level NSAppTransportSecurity key replaces the template dict (which allows local
// networking for every variant), so it is set explicitly per variant.
const APP_TRANSPORT_SECURITY: Record<string, boolean> = IS_DEV_VARIANT
  ? { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: true }
  : { NSAllowsArbitraryLoads: false };

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: "herp-mobile",
  version: "0.0.1",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "dark",
  backgroundColor: BACKGROUND,
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: false,
    infoPlist: {
      NSLocalNetworkUsageDescription: "herp connects to your herp server on the local network.",
      NSAppTransportSecurity: APP_TRANSPORT_SECURITY,
    },
  },
  android: {
    package: APP_ID,
    allowBackup: false,
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#FFFFFF",
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    [
      "expo-camera",
      {
        cameraPermission: CAMERA_PERMISSION,
        recordAudioAndroid: false,
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission: "herp opens your photo library so you can add photos to a task.",
        cameraPermission: CAMERA_PERMISSION,
        microphonePermission: false,
      },
    ],
    // The Scan document task's scanner (VisionKit on iOS, ML Kit on Android).
    ["react-native-document-scanner-plugin", { cameraPermission: CAMERA_PERMISSION }],
    [
      "expo-splash-screen",
      {
        backgroundColor: BACKGROUND,
        image: "./assets/logo-wordmark-light.png",
        imageWidth: 200,
        resizeMode: "contain",
      },
    ],
    ["expo-secure-store", { faceIDPermission: false, configureAndroidBackup: false }],
    ["./plugins/withNetworkSecurity.js", { cleartextTrafficPermitted: IS_DEV_VARIANT }],
  ],
  extra: {
    appVariant: IS_DEV_VARIANT ? "development" : "production",
  },
});
