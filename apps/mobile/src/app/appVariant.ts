import * as Application from "expo-application";

/**
 * @file Runtime build-variant flags derived from the application id; ALLOW_HTTP gates http servers
 * for the QR parser and the session client.
 */

/**
 * Build variant at runtime (plan §2). `APP_VARIANT=development` builds use the `.dev` application
 * id (`app.herp.mobile.dev`, or a locally changed id that keeps the suffix); only they may talk to
 * an http server. Release builds are https-only, which ATS and the network security config also
 * enforce natively.
 */
export const IS_DEV_VARIANT = (Application.applicationId ?? "").endsWith(".dev");

/** `allowHttp` for the QR parser and the session client. */
export const ALLOW_HTTP = IS_DEV_VARIANT;
