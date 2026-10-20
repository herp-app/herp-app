/**
 * @file Text hints where the user turns a permission back on. The app deliberately never links to
 * the system settings (follow-ups plan §6); these sentences say where to go instead. Pure module.
 */

/** Where to turn the camera on again, for `Platform.OS`. */
export function cameraSettingsHint(platform: string): string {
    return platform === "ios"
        ? "Turn it on in the iPhone Settings under herp → Camera."
        : "Turn it on in the phone's Settings under Apps → herp → Permissions → Camera.";
}

/** iOS only: the Local Network permission blocks a server on the company network. */
export const LOCAL_NETWORK_HINT = "Local Network access may be off: iPhone Settings → Privacy & Security → Local Network → herp.";
