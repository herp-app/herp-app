import HerpService from "../../src/HerpService";

/**
 * The smallest complete service. Everything it *is* — identity, version, permissions — and
 * everything it *ships* — the config folder next to this file — is declared in manifest.yml.
 * The code only says what the service does at runtime.
 */
const service = new HerpService({
    // Normally omitted: in a container the process runs in the image's WORKDIR, which is where
    // the manifest lives. This example is started from the repository root via tsx, so it says so.
    workdir: import.meta.dirname,
});

// Everything that needs credentials belongs in onReady. A managed container starts BEFORE it is
// installed — this fires once the core has handed the credentials over.
service.onReady(async () => {
    console.log(`${service.manifest.label} is installed and connected.`);
});

// A task the operator can run from the service's manage page.
service.task({
    name: "hello",
    title: "Say hello",
    path: "/tasks/hello",
}).onStart(async () => {
    console.log("Hello from the example service.");
    return { data: undefined, done: true };
});

await service.service.start();
