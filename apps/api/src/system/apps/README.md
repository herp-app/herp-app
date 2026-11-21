# system/apps

Everything the core does with apps: it knows them, installs and updates them, runs the containers of
managed apps and keeps their settings.

Two words come up everywhere:

- A **managed app** is an app whose container the core runs. The core pulls its image, starts and
  stops it and runs its sidecars. An **external app** runs somewhere else and only registers itself.
- The **consent** is the checksum over the package an operator reviewed. An install or update only
  applies a package that still matches it.

## Where to start

1. `AppService.ts`: the one entry. Resolvers call its named operations. It holds little logic and
   passes itself to the flows in the subfolders.
2. `AppRegistry.ts`: the list of app records in memory and how they are written.
3. `install/performInstall.ts` and `update/performUpdate.ts`: the two main flows. Each starts with
   one function that names every step in order.

## Folders

| Folder | What is in it | Start reading at |
| --- | --- | --- |
| `model/` | The app record: its schema, the split into record and instance file, the address of the app user. | `App.ts`, `appInstance.ts` |
| `registration/` | An app reports itself, and the reconcile at boot that brings managed apps to their deployed record. | `registerApp.ts` |
| `provisioning/` | Adding a managed app: pull the image, read what it says, write the record. | `provisioning.ts` |
| `package/` | Reading what an app ships: the installation data, docs, icon and release notes. Also the consent checksum over it, and the repair of a missing icon. | `installationSource.ts` |
| `configuration/` | Checking and applying the configuration and migrations an app delivers. | `applyAppConfigurations.ts` |
| `install/` | The install review, the install with its user step, and the uninstall. | `performInstall.ts` |
| `update/` | Finding pending updates, the update review, the update with its candidate and swap. | `performUpdate.ts` |
| `container/` | The container of a managed app: names (with the namespace of the instance), credentials, start, stop, redeploy, logs. | `runContainer.ts` |
| `sidecars/` | Helper containers next to an app. | `sidecars.ts` |
| `ingress/` | What is reachable from outside: published ports and the public api prefix. | `publishedPorts.ts` |
| `runtime/` | The container runtime behind an interface: docker, or none. `image/` reads registries and image archives. | `ContainerRuntime.ts` |
| `settings/` | The settings an app declares and the values an admin enters. | `AppSettingsService.ts` |
| `delegation/` | An app acting as a user: the tokens and their checks. | `userDelegation.ts` |
| `process/` | Calls to the running app: its health and its tasks. | `appHealth.ts` |
| `live/` | What an open browser sees live: the run document with its steps, and the `app:state` event. | `AppInstallDocument.ts` |

## Rules

- **Who may import whom.** Roughly from low to high: `runtime` → `model`, `package`, `live` →
  `container`, `ingress`, `sidecars` → `configuration`, `install`, `update` → `registration` →
  `AppService`. A lower folder should not import a higher one. The flows get the service as a
  parameter (`service: AppService`, a type import) and use its `@internal` methods for the list,
  the lock and the runtime.
- **Known exceptions** to that order, not cleaned up yet: `container/containerControl.ts` and
  `container/redeploy.ts` use `sidecars/` (and `redeploy.ts` uses `settings/`), `container/runContainer.ts`
  uses `ingress/`, and `update/pendingUpdates.ts` starts the reconcile of `registration/`.
- **Resolvers call `AppService` only.** Permissions are checked in the resolver, never here.
- **Steps report through `live/runStep.ts`.** A step is marked running, done or failed there, so
  every flow reports a failure the same way.
- **Shared small things live once:** the address of the app user in `model/appUser.ts`, container
  names in `container/containerNames.ts`, the wait for an app to report itself in
  `container/confirmWait.ts`, the consent checksum in `package/consent.ts`.
- **The icon belongs to this instance.** `icon` on a record is the hid of an asset in the database
  here, so it is a field of the instance file and does not travel. No field of the record that
  travels may point at content (a spec in `model/AppSchema.spec.ts` checks it). A reference is only
  trusted when its asset is found. `package/ensureAppIcon.ts` brings a missing icon back at boot
  and when an external app registers: from the avatar of the app user, or from the package.
- **Names on the docker host come from `container/containerNames.ts`.** The alias is the name of
  an app inside this herp instance. The docker name is the alias with the prefix of
  `containerRuntime.namespace`, when one is set, and the same goes for sidecars, candidates, the app
  network and the named volumes. Never pass an alias to the runtime as a container name. A container
  is removed by its name only through `container/ownContainers.ts`: with a namespace it must carry
  the label `herp.instance` of this instance. So several herp instances can share one docker daemon.
  By convention each instance also gets its own network (`containerRuntime.network: "<namespace>-apps"`).
- **Tests** sit next to their file as `*.spec.ts`. The shared harness is `apps/api/test/appsHarness.ts`,
  the fake container runtime is `apps/api/test/FakeContainerRuntime.ts`.
