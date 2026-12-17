<p align="center">
  <a href="https://herp.app"><img src="https://raw.githubusercontent.com/herp-app/herp-app/main/docs/assets/herp-logo.png" alt="herp" width="96" height="96"></a>
</p>

# herp-connect

The client for the [herp](https://herp.app) API. Use it in Node scripts and services that read or
write herp content.

If you build a herp app, start with [herp-app](https://www.npmjs.com/package/herp-app) instead. It
brings this client already connected.

## Install

```bash
npm install herp-connect
```

You need an api key. Create one in herp under **API Keys**. herp shows its secret only once, keep it
out of your code.

## Use

```ts
import HerpConnect from "herp-connect";

const herp = new HerpConnect({
    host: "https://herp.example.com",
    port: 443,
    routePrefix: "/api",
    apiKey: process.env.HERP_API_KEY ?? "",
    apiSecret: process.env.HERP_API_SECRET ?? "",
});

type Customer = {
    _hid: string;
    name: string;
    city?: string;
};

// Bundle and entity say what to read, here the customers of the bundle "sales".
const { data } = await herp.content.listRaw<Customer>("sales", "customer", { limit: 20 });

const created = await herp.content.createRaw<Customer>("sales", "customer", { name: "Example Ltd" });
await herp.content.updateRaw<Customer>(created._hid, { city: "Berlin" });
await herp.content.deleteRaw(created._hid);
```

Every call is signed with the secret, the secret itself is never sent.

## What is in it

- `herp.content` reads and writes records. `listRaw`, `getRaw`, `createRaw`, `updateRaw` and
  `deleteRaw` work with plain objects, the names without `Raw` return a document object.
- `herp.rest` calls any other route of the API with `get`, `post`, `put` and `delete`.
- `herp.websocket` receives events. The connection opens on first use.
- `herp.formCollaboration` joins a form that several users edit at the same time.
- `herp.asUser(token)` acts as the user whose token herp gave to your app.
- `runInTenant` runs your calls in another tenant.

Reads are cached for one second. Switch that off with `new HerpConnect(connection, { cache: { enabled: false } })`.

## License

Apache License 2.0, see [LICENSE](https://github.com/herp-app/herp-app/blob/main/packages/herp-connect/LICENSE).
It gives no right to use the names and logos "herp" and "hERP" for your own product or service.
