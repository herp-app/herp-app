import HerpApp from "../../src/index";

/**
 * @file The smallest complete app. Everything it *is* — identity, version, permissions — and
 * everything it *ships* — the config folder next to this file — is declared in manifest.yml.
 * The code only says what the app does at runtime: one task, and one entry of the search palette
 * with its panel.
 */
const app = new HerpApp({
    // Normally omitted: in a container the process runs in the image's WORKDIR, which is where
    // the manifest lives. This example is started from the repository root via tsx, so it says so.
    workdir: import.meta.dirname,
});

// Everything that needs credentials belongs in onReady. A managed container starts BEFORE it is
// installed — this fires once the core has handed the credentials over.
app.onReady(async () => {
    console.log(`${app.manifest.label} is installed and connected.`);
});

// A task the operator can run from the app's manage page.
app.task({
    name: "hello",
    title: "Say hello",
    path: "/tasks/hello",
}).onStart(async () => {
    console.log("Hello from the example app.");
    return { data: undefined, done: true };
});

// An entry of the search palette (Cmd+K): "Ask the example: <typed text>" opens the panel in
// widgets/palette.js inside the palette. Users with the read right on this app see it once it is
// installed. The panel bundle is served under the app's UI root, at `widgets/palette.js`.
app.paletteEntry({
    name: "ask",
    label: "Ask the example",
    description: "Shows the question in a small panel",
    icon: "chat",
    entry: "widgets/palette.js",
});
await app.static({ root: "widgets" });

await app.app.start();
