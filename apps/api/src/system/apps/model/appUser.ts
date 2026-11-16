/**
 * @file The user of an app. An install creates one user per app, with the address
 * `<name>@herp.app`. Every place that needs this address builds it here.
 */

/** The address of the user of an app, as the install creates it. */
export function appUserEmail(appName: string): string {
    return `${appName}@herp.app`;
}
