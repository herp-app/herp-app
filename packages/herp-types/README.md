<p align="center">
  <a href="https://herp.app"><img src="https://raw.githubusercontent.com/herp-app/herp-app/main/docs/assets/herp-logo.png" alt="herp" width="96" height="96"></a>
</p>

# herp-types

The shared types of [herp](https://herp.app): schemas and fields, forms, views, layouts, menus,
workflows, permissions and the app manifest. The core, the web app and herp apps use the same ones.

If you build a herp app, you get this package with [herp-app](https://www.npmjs.com/package/herp-app).

## Install

```bash
npm install herp-types
```

## Use

```ts
import { hidType, isHid, toHid } from "herp-types";
import { appSafeName } from "herp-types/utils";

// Every record in herp has a hid: its type and an id.
const hid = toHid("Content__sales__customer", "6b23245cd2a78ce852d2ddec");
isHid(hid);      // true
hidType(hid);    // "Content__sales__customer"

// The name of an app as it stands in a url.
appSafeName("shop.example.com");   // "shop-example-com"
```

## Entries

| Import | What is in it |
| --- | --- |
| `herp-types` | All types, and the helpers for hids |
| `herp-types/utils` | Helpers apps share with the core: headers, signature, urls, enumerations |
| `herp-types/app` | Reads an app package: manifest, configuration files, icon, release notes, docs |
| `herp-types/cloud` | What an app manifest can ask of herp Cloud |
| `herp-types/slim` | The hid helpers and workflow task readers, without any dependency |

## License

Apache License 2.0, see [LICENSE](https://github.com/herp-app/herp-app/blob/main/packages/herp-types/LICENSE).
It gives no right to use the names and logos "herp" and "hERP" for your own product or service.
