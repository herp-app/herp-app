import HerpApp from "herp-app";

/**
 * @file The process of the masterdata app. The app delivers configuration only (config/, read from
 * the working directory together with manifest.yml), so the process registers with the core,
 * answers the install and runs no logic of its own.
 */

/** The app has no settings of its own. */
export type IConfiguration = Record<string, never>;

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IConfiguration>();

try {
    await app.app.start();
} catch (error) {
    console.error("masterdata app failed to start", error);
    process.exit(1);
}
