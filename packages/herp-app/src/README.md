# herp-app source layout

`index.ts` is the package entry. Everything an app imports from `"herp-app"` is exported there.
`ui/index.tsx` is the second entry, `"herp-app/ui"`.

| Folder / file | What is in it | Where to start reading |
| --- | --- | --- |
| `index.ts` | The public exports of the package. No logic. | Read it first to see the public names. |
| `HerpApp.ts` | The `HerpApp` class an app author works with. The constructor boots the app: manifest, configuration, connector, running app. | The constructor, then the public methods. |
| `HerpAppOptions.ts` | The types `IAppConfiguration` (shape of config.json) and `IHerpAppOptions` (constructor options). | Whole file, it is short. |
| `builtinTasks.ts` | The tasks every app has: restart and clear cache. | `registerBuiltinTasks`. |
| `runtime/` | The running process: the fastify servers (`HerpAppInstance`), the install and settings-changed routes (`installRoutes`), tasks, workflow nodes, the document types of the block system, entries of the search palette, parked files and the config.json store. | `HerpAppInstance.ts`. |
| `core/` | Talking with the herp core: reading the app's own settings, the time functions with the tenant's zone, checking that a call was signed by the core, the connector that acts as a user, the address of a sidecar. | `appSettings.ts`, `appTime.ts` (`app.time()`), `tenantZones.ts` (the cached zones of the tenants). |
| `package/` | Reading what the app ships from its working directory: manifest, installation data, icon, release images, readme and docs. The meaning of these files is in `herp-types/app`. | `appManifest.ts`. |
| `addons/` | The addon base class and the UI addon (React frontend through @fastify/vite). | `HerpAppAddon.ts`. |
| `ui/` | React helpers for the frontend of an app. Exported as `herp-app/ui`. | `ui/index.tsx`. |
| `types/` | Types for UI pages. | `ui-pages.ts`. |

Rules for this folder:

- A new public name is added to `index.ts` (or `ui/index.tsx`). Apps never import a file directly.
- Files inside a folder import `HerpApp` only as a type, so there is no import cycle with the entry.
- A spec lives next to its source file (`*.spec.ts`).
