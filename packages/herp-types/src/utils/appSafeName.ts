/** @file The url-safe form of an app name, shared by the core, the web and the SDKs. */

/**
 * The url-safe form of an app name: `my-shop.example.com` becomes
 * `my-shop-example-com`. It is the segment under `/apps/<safeName>/…` the app proxy,
 * the embedded token and every app url in the web use, so all of them must agree on it.
 */
export function appSafeName(appName: string): string {
    return appName.replace(/\./g, "-");
}
