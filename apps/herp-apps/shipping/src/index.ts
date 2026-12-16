import HerpApp from "herp-app";

/**
 * @file The shipping app process. The app is in development: it starts, connects to herp and logs
 * that it runs. It has no tasks, nodes or widgets yet.
 */

// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp();

// Runs once herp has handed over the credentials, so only after the app is installed.
app.onReady(() => {
    console.log(`${app.manifest.label} ${app.manifest.version} is installed and connected.`);
});

try {
    await app.app.start();
    console.log(`${app.manifest.label} ${app.manifest.version} started.`);
} catch (error) {
    console.error("shipping app failed to start", error);
    process.exit(1);
}
