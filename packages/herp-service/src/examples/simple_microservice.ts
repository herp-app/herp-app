import HerpConnect, { ConnectionDetails } from "../../../herp-connect/src/HerpConnect";
import HerpService from "../HerpService";
import HerpServiceConfiguration from "../HerpServiceConfiguration";
import * as Path from 'path';



// Create a configuration manager to store connection details, microservice settings and so on.
const configuration = new HerpServiceConfiguration<{connection: ConnectionDetails, server: {port: number}}, {myData: {counter: number, numberOfUsers: number}}>(Path.join(__dirname, `config${process.env.NODE_ENV ? "." + process.env.NODE_ENV : ""}.json`,), {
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
const connector = new HerpConnect(configuration.get().connection);


const microservice = new HerpService(connector, {
    _hid: "Microservice.6867700976f9340a279f395e",
    name: "example_simple_microservice",
    label: "Simple Microservice Example",
    description: "A very basic microservice that register and install example entity and provides an endpoint",
    host: "localhost",
    port: configuration.get().server.port,
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    type: "microservice",
    version: "1.0.0",
    endpoints: [{
        path: "/data-endpoint",
    }],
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


// Handle after installation logic like saving api key and secret to config
microservice.on("installed", (data) => {
    configuration.set("connection", {
        apiKey: data.apiKey,
        apiSecret: data.apiSecret,
    });
    configuration.save();
});

// add the endpoint to the microservice
microservice.fastify.get("/endpoint1", (request, resolve) => {
    if (!configuration.getCustom("myData").hasOwnProperty("counter")) {
        configuration.setCustom("myData", "counter", 0);
    }
    const count = configuration.getCustom("myData").counter + 1
    configuration.setCustom("myData", "counter", count);
    configuration.save();
    resolve.send({text: "You are visitor number: ", count});
});




async function service() {
    try {
        const userList = await connector.content.list("system", "users");
        configuration.setCustom("myData", "numberOfUsers", userList.length);
        configuration.save();
    } catch (E) {
        console.warn("E", E);
    }
}


microservice.start();
service();