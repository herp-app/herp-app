import { ConnectionDetails } from "herp-connect";
import HerpService, { HerpServiceUiAddon } from "../../src/HerpService";
import HerpServiceConfiguration from "../../src/HerpServiceConfiguration";
import * as Path from 'path';



// Create a configuration manager to store connection details, microservice settings and so on.
const configuration = new HerpServiceConfiguration<{connection: ConnectionDetails, server: {port: number}}, {myData: {counter: number, numberOfUsers: number}}>(Path.join(import.meta.dirname, `config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`,), {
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
const microservice = new HerpService({
    _hid: "Microservice.6867700976f9340a279f395e",
    name: "example_ui_microservice",
    label: "Ui Microservice Example",
    description: "A very basic microservice that register and install example entity and provides an endpoint",
    host: "localhost",
    port: configuration.get().server.port,
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    type: "microservice",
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
    const ui = new HerpServiceUiAddon();
    await microservice.addon(ui);
    await microservice.service.start();
};
start();

