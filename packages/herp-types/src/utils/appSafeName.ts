/**
 * The url-safe form of an app name: `calculator.his-print-service.de` becomes
 * `calculator-his-print-service-de`. It is the segment under `/apps/<safeName>/…` the app proxy,
 * the embedded token and every app url in the web use, so all of them must agree on it.
 */
export function appSafeName(appName: string): string {
    return appName.replace(/\./g, "-");
}
