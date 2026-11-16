import { ConnectionDetails } from "herp-connect";
import HerpApp, { HerpAppUiAddon } from "../../src/index";
import HerpAppConfiguration from "../../src/runtime/HerpAppConfiguration";
import * as Path from 'path';

/**
 * @file Example of an app with a React UI through the UI addon.
 */



// Create a configuration manager to store connection details, app settings and so on.
const configuration = new HerpAppConfiguration<{connection: ConnectionDetails, server: {port: number}}, {myData: {counter: number, numberOfUsers: number}}>(Path.join(import.meta.dirname, `config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`,), {
    connection: {
        apiKey: "",
        apiSecret: "",
        host: "http://localhost",
        port: 5050,
        routePrefix: "/api",
    },
    server: {
        port: 6100,
    }
});

// setup connector
const app = new HerpApp({
    _hid: "App.6867700976f9340a279f395e",
    name: "example_ui_app",
    label: "Ui App Example",
    description: "A very basic app that register and install example entity and provides an endpoint",
    host: "localhost",
    port: configuration.get().server.port,
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    type: "app",
    version: "1.0.0",
    endpoints: [],
}, {
    configurations: [],
    permissions: [
        {
            label: "Read Users",
            type: "allow", 
            schema: "Content__system__users",
            actions: ["read"],
        }
    ],
});



const start = async () => {
    const ui = new HerpAppUiAddon();
    await app.addon(ui);
    await app.app.start();
};
start();

