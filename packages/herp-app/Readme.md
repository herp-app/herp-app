<p align="center">
  <a href="https://herp.app"><img src="https://raw.githubusercontent.com/herp-app/herp-app/main/docs/assets/herp-logo.png" alt="herp" width="96" height="96"></a>
</p>

# herp-app

The SDK a herp app is built on. An app is a self-contained process in its own container: it
never extends the herp API — it talks to the core through generic endpoints with the credentials it
is handed at install, and everything it *ships* (configuration, migrations, release notes) is
declared by files, not by code.

The best reference is a real one: [apps/herp-apps/invoice](https://github.com/herp-app/herp-app/tree/main/apps/herp-apps/invoice) is a
complete app whose manifest and Dockerfile document the contract inline. A minimal runnable
example lives in [examples/simple_app](https://github.com/herp-app/herp-app/tree/main/packages/herp-app/examples/simple_app).

## What an app is made of

```
my-app/
├── manifest.yml        # what the app IS — identity, version, permissions, paths
├── icon.svg            # its face — svg or png, ≤256 KB; shows in the list and as the
│                       # app user's avatar (icon.png works too, or `icon:` in the manifest)
├── config/             # what it SHIPS — bundle configuration as plain yml (state, not operations)
├── migrations/         # versioned history for updates — NNNN__name.migration.yml
├── releases/           # release notes per version — <version>.md
│   └── assets/         # images the notes reference, relative paths — shipped, never fetched
├── Readme.md           # shown on the Info tab of the app page (README.md / readme.md work too)
├── docs/               # documentation, shown on the Documentation tab — needs docs/index.md
├── src/index.ts        # what it DOES — the process
└── Dockerfile          # how it runs — WORKDIR is the contract, see below
```

### manifest.yml

```yaml
name: my-app            # lowercase letters, digits, "_", ".", "-" — max 32 chars.
                            # The app's registered identity, and its user's address
                            # (<name>@herp.app). What a managed container actually runs and
                            # is addressed under is the ALIAS chosen — or derived from the
                            # image — at Apps → Add, held to this same rule ("-next" is
                            # reserved there for update candidates).
label: My App
description: What this app does, in one line.

hid: App.<24 hex>  # the app's identity — never change it
bundle: Bundle.<24 hex>     # the bundle it owns

version: 1.0.0              # semantic, MAJOR.MINOR.PATCH. Updates, migrations and release
                            # notes are all keyed by it — raise it in the same commit that
                            # changes what the app ships.

permissions:                # what the app asks to be allowed to do; the operator sees
  - label: My Data          # this list before installing
    type: allow
    schema: Content__mybundle
    actions: [all]

userRolePermissions:        # what every user gets on the content your app brings. The first
  - label: My Data          # install adds it to the default user role; the operator sees it in
    type: allow             # the review and can switch it off. Only `allow` on your own
    schema: Content__mybundle  # content is taken (Content__<your bundle> or one of its
    actions: [all]          # entities). An update grants nothing.

ingress:                    # ports that have to be reachable from OUTSIDE herp — a client on
  - port: 7100              # another machine, a mount in a file manager. Talking to the core
    label: Client API       # needs none of this; that runs over the internal network.
    description: What clients connect to. Without it the app runs, but nothing reaches it.
    required: false         # default true — false means the app degrades instead of breaking

actAsUser: true             # asks to act as the user the app works for — granted only by the
                            # operator at the review (see below); leave it out to act as itself
```

### ingress — ask, never take

An app names the port it listens on and what it is for. It never names a host port: which number
it appears under on the machine, and on which interface, is the operator's decision — they are the
only one who knows what else runs there. Declaring opens nothing. The operator sees the list at the
review and maps each port under **Ports** on the app's page; an unmapped port simply is not
published, which is where every app starts. A mapping binds when the container is next created, so
a change takes effect on redeploy.

What listens there is `app.publicRoutes()`, on `server.publicPort` (7100 by default) — a second
server, deliberately not the one the core talks to. The core-facing port carries `/install`, which
hands over credentials without authenticating because only the core's network reaches it; a port
published for an outside client must not carry that too. The public server has nothing on it but
what you register, and nothing about it is trusted — its authentication is yours to write.

```ts
app.publicRoutes((instance) => {
    instance.post("/clients/enroll", enroll);   // your auth, your surface
});
```

The parser validates all of this at your own startup — a broken manifest never leaves your desk.
Everything the file means is shared code between the SDK and the core
(`herp-types/app`), so the two can never disagree about a package.

### actAsUser — act as the user, granted by the operator

An app acts as itself by default: its own user (`<name>@herp.app`) with the permissions its
manifest asks for. An app that works *for* someone — a page showing the user's records, a node
writing on the job user's behalf — asks with `actAsUser: true` instead. Asking grants nothing: the
operator sees a warning in the install or update review and grants it by confirming that review; an
update that drops the key revokes it, and so does an uninstall.

Once granted, the core hands the app a short-lived token of the user it works for:

- requests through the core's proxy (`/apps/<app>/api/…`) carry one that lives two minutes;
- workflow node calls carry the job user's, living the node's `timeout` plus a minute (at most an
  hour), as `request.userToken`.

The core takes the token only together with the app's own signature, so it is worth nothing outside
the app. It carries the user's **data** rights — records, assets, comments, workflow tasks, the
configuration reads — never administration: identities, apps, the instance, herp Cloud and every
configuration write stay refused, an administrator's token included. The one exception: a workflow
the app starts (a manual trigger, or a content event its writes fire) runs as the user with all of
their rights. Records written with it name the user as their author.

```ts
app.routes((instance) => {
    instance.get("/my-notes", async (request) => {
        const user = app.userConnector(request);    // nothing without a token
        if (!user) return [];
        return (await user.rest.get("/content/mybundle/notes")).data;
    });
});

node.onExecute(async (request) => {
    const user = app.userConnector(request);        // reads request.userToken
    // …
});
```

A user connector speaks REST only and never caches. `connector.appApi(name)` calls another app's
api through the core's proxy, as the connector it is called on — the user's, on a user connector.

Never log, store or prompt the token: while it lives, it is the user's credential. Adding
`actAsUser` changes what the operator consents to, so it ships with a version bump — without one,
reconcile and reapply refuse the changed package.

### config/ — ship state, not operations

Put the bundle's configuration files in `config/` exactly as they look in a herp configurations
tree (entities, fields, views, forms, …). The core derives idempotent ensure-operations from them
at install: it merges into what exists, shows the operator per object what would change, and a
re-install that changes nothing writes nothing. Ship the *current* state.

**One hid, one document.** A delivered document keeps its type, name and bundle for its hid. To
rename an entity or a field, ship the new name in `config/` under the same hid **and** a
`renameEntity` or `renameField` migration in the version that ships it: the update runs the
migration first, and the configuration then finds the document under its new name. Every other
rename or move is refused before the first write: a renamed form, menu or other type, a rename
without its migration, and a document moved to another bundle.

**What an update keeps.** The installation and other apps add to what you deliver: a field in one
of your entities, a placement in your form, a column in your view, an item in your enumeration, a
source in your timeline. These are *configuration lists*, and a delivery only ever adds to them:
your entries are written, the entries of others stay where they are. The lists are

- `fields` and the search fields (`search.fields`) of an entity,
- `layouts[].slots`, `actions` and `actionLayout` of a form, display or dashboard,
- `viewType` (`columns`, `rowActions`, `itemActions`) and `actions` of a view,
- `sources.plugins` of a timeline,
- `items` of an enumeration field.

The price: an entry you stop delivering stays on the instance. Take it out with a
`removeConfigurationListEntry` operation in a migration (see below). Every other key of an object is
yours: the update writes it. The exception is the `format` of a serial field, which is written at
the first install only and belongs to the installation after that.

**Placement ids.** Every placement in `layouts[].slots` carries a stable id, `_hid: Item.<24 hex>`.
Ship the ids in your ymls (`herp-cli hid` makes one, or save the form once in a designer). The
merge knows a placement by this id, so a text you reword stays the same placement on every
instance. Two placements of one layout must not share an id.

**Adding to another app (docking).** Your own bundle is the `bundle` of your manifest, and every
bundle whose bundle config you ship. A config object with the `bundle` of another app is a *dock*:
it carries only `_hid`, `type`, `bundle` and `name` of the object it adds to, and what it adds.

```yaml
# config/docks/product.entity.yml — adds a field of your bundle to the product of masterdata
_hid: Entity.<the product entity>
type: entity
bundle: Bundle.<the masterdata bundle>
name: product
fields:
  priceTable: Field__document.<a field your app delivers>
```

An entity dock may also carry `search.fields` for the fields it docks, so they are searchable.

A dock may only place objects your app delivers in its own bundle, never takes a key somebody else
holds and never creates or changes the object itself. The install is refused with a message when
the other app is not installed. A menu, a workflow or a widget type has no list to add to: deliver
those in your own bundle (a menu names its `parent` itself, so it can hang below a menu of another app).

**Features — parts the operator switches on.** A feature is an optional part of your bundle.
Everything without a `feature` key is the core of your bundle: always delivered, never off. A
feature is one yml:

```yaml
# config/features/billing/billing.feature.yml
_hid: Feature.<herp-cli hid>
type: feature
bundle: Bundle.<your bundle>
name: billing                  # letters, digits, _ and -; it becomes a folder on the instance
label: Billing
description: Invoices for the orders.   # optional, the review shows it
enabledByDefault: true         # optional: checked when the operator reviews an install
requires: []                   # optional, see below
```

A document joins the feature with the top-level key `feature`, right after `bundle`:

```yaml
_hid: Form.<hid>
type: form
bundle: Bundle.<your bundle>
feature: Feature.<billing>
name: invoiceForm
```

- The key works on entity, field, menu, persona, layout, layoutEmbedded, form, view, display,
  dashboard, assetType, fieldWidgetType, fieldWidget, timeline, workflow and counter. A bundle yml
  and a feature yml never carry it. A `feature` inside an inner block means nothing.
- The folder `config/features/<name>/` is only a convention. The key decides, wherever the file
  lies. On the instance a new document of a feature is filed under
  `<bundle>/features/<name>/<type folder>/`. A file that is already there never moves.
- A dock carries `feature` when a feature delivers it. Its fields and entries then arrive with that
  feature only, e.g. `config/features/billing/docks/order.form.yml` places the billing fields in a
  form of your core.
- A feature may ship its own translation yml for the bundle and a language, with `feature` as a
  marker. The instance keeps one translation per bundle and language: the delivery merges the
  translations of the units that are on. A key with two different texts in two units of one bundle
  and language refuses the package.
- Use `.yml`. A `.yaml` file is read from the package, but no writer on the instance finds it.

Which features an instance gets:

- The install review lists the features with a checkbox each, checked by `enabledByDefault`. An
  install without a choice takes the features with `enabledByDefault: true`.
- An update keeps the installed features and updates them. A feature that is new in the version is
  offered switched off. An update never takes `enabledByDefault`.
- The app page switches on more features later (Features tab), with the same review.
- Nothing switches a feature off.
- What a chosen feature needs (`requires`, below) is switched on with it.

A document changes its unit only through a delivery: set, change or remove `feature` in `config/`
and ship a version. A document without the key belongs to the core. A migration cannot move a
document into or out of a feature, and your delivery overwrites a `feature` key the operator set
by hand on one of your documents.

**What your app builds on (`requires`).** A dock, and every hid in your ymls that names an object of
another app (a field in a form, the `parent` of a menu, a widget), needs the unit of that object in
`requires`: the core of its bundle, or the feature it belongs to. The core of your bundle declares
it in your bundle yml:

```yaml
# config/myapp.bundle.yml
_hid: Bundle.<your bundle>
type: bundle
name: myapp
label: My App
requires:
  - bundle: Bundle.<the masterdata bundle>   # the core of masterdata
    label: Masterdata                         # only for messages
```

A feature yml (a part of your bundle the operator switches on) takes `requires` the same way, for
what only that feature needs:

```yaml
# config/features/billing/billing.feature.yml
_hid: Feature.<billing>
type: feature
bundle: Bundle.<your bundle>
name: billing
requires:
  - bundle: Bundle.<your bundle>
    feature: Feature.<tracking>    # a feature of your own bundle: switched on with billing
    label: Tracking
  - bundle: Bundle.<the depot bundle>
    feature: Feature.<ledger>      # a feature of another installed app: switched on there too
    label: Depot › Ledger
```

- An entry is `bundle` alone (the core of that bundle) or `bundle` and `feature` (one feature of
  it, which brings the core of its bundle too). `label` is optional and only used in messages.
  There is no version and no other key: the check is against what the instance holds.
- Requiring a bundle gives you its core, never its features. A feature always has the core of its
  own bundle; you never write that.
- It is transitive: what your requirements require, you may point at too.
- System objects need no entry: the system bundle, its fields, layouts and widget types.
- The check covers the whole package, also the features nobody switches on. A reference or a dock
  into a unit you do not require refuses the install, the update and the activation. The message
  names the entry to add: `add {bundle: Bundle.<hid>} to its requires`. The targets of your
  migrations follow the same rule.
- The core never builds on a feature of its own bundle: not in `requires`, not by a reference, not
  by a dock. Move what the core needs into the core.
- Units may not need each other in a circle.
- A second bundle your package ships is a unit of its own too. Before its objects point into your
  first bundle, its bundle yml lists that bundle in `requires`.

The review shows what a requirement means on this instance, before anything is written:

- a feature of your app that a chosen one needs is switched on too ("activates also");
- a feature of another installed app that you need is switched on in that app as well, listed per
  app;
- `install <label> first` when the instance does not have the bundle you require. On a fresh
  instance, install the apps in the order of their `requires`;
- `update <app> first` when the other app's package changed since its install, or when its
  installed version does not deliver the feature you need.

A feature of your app that is on by itself (on by default at an install without a choice, or
already there because its objects lie on the instance) stays off when a requirement of it cannot be
met: the run goes on without it and logs why. A busy app is the exception. While another run of the
app you need is in flight, the install, update or activation is refused with `"<app>" is busy:
another run of it is in flight — try again when it is done`, also for a feature on by itself. Try
again when that run is done.

A reapply switches nothing on. A feature of your app that an installed feature needs and that is
not installed refuses it: activate that feature first. A reconcile switches such features of your
own app on. Neither ever switches on a feature of another app: such a need refuses the run. A
reference or a dock without its `requires` entry refuses an install, an update and an activation.
A reapply and a reconcile of a package that was already consented go on, and write it as a warning.

### migrations/ — versioned history for updates

A fresh installation gets the state and runs **no** migrations. An update runs every migration
between the installed and the new version, in order. So a migration exists for the one thing state
cannot express: a change to something that already exists — a rename, a backfill, a data move.

The workflow is copy-based: make the change in a running herp (the designer writes a migration
file into `configurations/<bundle>/migrations/`), copy that file into your app's
`migrations/`, give it a `version:` — the version that ships it — and a speaking filename
(`0002__rename-active.migration.yml`). The core strips its own bookkeeping (`_mid`, `source`,
`sequence`) and re-mints it on the receiving side.

Rules, all enforced at your startup or at the operator's review — never silently:

- `version` must be semantic and must not exceed the manifest's version.
- Allowed operations: everything `ensure*`, plus `addField`, `removeField`, `renameField`,
  `changeFieldType`, `setDefault`, `renameEntity`, `removeEntity`,
  `removeConfigurationListEntry`. No `script`, no `databaseScript`, nothing in the `system` bundle.
- `removeConfigurationListEntry` takes one entry out of a configuration list:
  `{ configType: form, name: articleForm, bundle: mybundle, list: layouts, entry: Item.<id> }`. `entry`
  is the id of a placement, the hid an entry places (a field, a menu, an entity) or the key of an
  enumeration item. For a field use `configType: field` and `list: items`.
- Every target (entity, `setDefault` field) must exist — or arrive in the same delivery.
- `renameEntity` and `renameField` go together with the new name in `config/`, under the same hid.
  The update checks your `config/` against the instance as the renames of its range leave it, so
  the rename must lie between the installed and the new version.
- `feature: Feature.<hid>` next to `bundle` makes it a migration of that feature. The hid must name
  a feature yml of your package, and `bundle` must be the bundle of that feature. Your startup
  stops on a wrong one.
- A migration of a feature runs in an update only where the feature is installed, or its documents
  already lie on the instance, when the update starts. Everywhere else it is marked as applied and
  never runs: switching the feature on later, in the same update or on the app page, delivers its
  current state and runs no migrations.
- An operation never carries `feature`, not even `null`, and `ensureFeature` / `removeFeature` are
  refused. The operator's choice installs a feature, and your `config/` says what a document
  belongs to. So the output of `export-bundle-migration`, which copies `feature` from the
  documents, is no app migration: copy the files the designer writes.

### releases/ — one note per version

`releases/1.1.0.md`, markdown with optional frontmatter (`title`, `date`, `breaking: true`).
The operator reads exactly the notes of the versions an update covers. Broken frontmatter renders
as plain markdown — prose can never fail an install.

Images work when they ship with the package: `![the new list](assets/list.png)` next to the notes
(svg/png/jpeg/gif/webp, ≤512 KB each, at most 12 per package — the whole releases folder has to fit
the 8 MB an image read allows). They travel with the review and render from the delivered bytes —
an external URL is never fetched (a changelog must not learn when an operator reads it) and shows
as its alt text instead. A referenced file that is missing fails at startup, like a declared icon;
the core reading an already-published image is tolerant and renders such a note's alt text.

### Readme.md and docs/ — what the app page shows

The app page in herp shows the readme on its Info tab and the docs folder on a Documentation tab.
Both are optional and are read only when someone opens the page, never at install, so they do
not count against the 8 MB an install reads.

- The readme is `README.md`, `Readme.md` or `readme.md` next to the manifest, or the file
  `readme:` names in the manifest.
- The docs folder is `docs/`, or the folder `paths.docs` names. Its entry page is `index.md`.
  Without `index.md` there is no Documentation tab. Subfolders are fine, every `*.md` is a page.
- A page gets its title from the frontmatter `title`, or from its first `#` heading.
- Links to other pages (`[setup](guide/setup.md)`) and images resolve relative to the page.
  Nothing may leave the docs folder (readme images stay in the working directory).
- Images ship with the package like release-note images: svg/png/jpeg/gif/webp, ≤1 MB each, at
  most 50 for readme and docs together. An external image URL is never fetched.
- The SDK answers both on `GET /install/docs` for the core. A declared readme or docs folder that
  is missing, a declared docs folder without `index.md` or a missing image fails at startup.
  `GET /docs` stays free for the app's own page.

## The process

```ts
import HerpApp from "herp-app";

// Identity, version, permissions and the shipped folders all come from manifest.yml,
// read from the working directory.
const app = new HerpApp<MyConfigShape>();

// Everything that needs credentials belongs in onReady: a managed container starts
// BEFORE it is installed, and this fires once the credentials have arrived.
app.onReady(async () => {
    await myStartupWork(app.connector);
});

// A task the operator can run from the manage page.
app.task({ name: "resync", title: "Resync everything", path: "/tasks/resync" });

// A workflow node users can wire into their flows.
app.node({ name: "calculate", label: "Calculate", inputs: { /* field defs */ } });

// An entry of the search palette (Cmd+K) that opens a panel of the app.
app.paletteEntry({ name: "note", label: "Write a note", icon: "edit_note", entry: "widgets/palette.js", command: "note" });
await app.static({ root: "build/widgets" });

await app.app.start();
```

`app.connector` is the authenticated connection to the core, `app.app.fastify` the
underlying fastify instance for your own routes, `app.configuration` the config manager backed
by the mounted `configuration/config.json` — which is also where the core writes your credentials
at install. Never commit that file with real values.

## An entry in the search palette

`app.paletteEntry({ name, label, icon?, description?, entry, export?, command?, weight? })` adds an entry to the
search palette (Cmd+K). It travels with the registration, like tasks and nodes, so declare it
before `app.app.start()`. While a user types, the palette lists it as "<label>: <typed text>".
Only users with the read right on the app (List apps, which a role may filter to single apps) see
it, and only while the app is installed. `entry` is made of letters, digits, `.`, `_`, `-` and
single slashes, with no `.` or `..` segment; the SDK and the core refuse anything else. The `label` is English; the web translates it with the
app's translations.

`command` (optional) is a short lowercase word, e.g. `note`: a letter, then letters, digits and `-`,
at most 24 (`isValidPaletteCommand` in `herp-types/utils`). One app cannot use it twice; two apps
may share one, and the palette then lists both. While the search starts with `/`, the palette lists
only commands: `/` or a part of a command lists them as "/note" with the label, `/note` alone opens the
panel with an empty question, and `/note some text` puts the entry at the top with the question
"some text", so Enter runs it. The typed word is read in lowercase and may be the start of a
command (`/no some text` lists every command it begins, the full one first).

`weight` (optional) places the entry among the other hits, higher lists higher: a whole number from 0
to 800 (`isValidPaletteWeight`), 500 when empty. The web's built-in sources have fixed weights:
the calculator 900 (it only answers an expression), navigation 400, records 300. So an entry without
a weight is the first row of a normal search, and Enter runs it. The chip "Apps" lists only the app
entries; it and the type chips of the records exclude each other.

Choosing the entry opens its panel inside the palette, in place of the results: the component
`export` (default `default`) of the ES module at `entry` under the app's UI root. Serve it with
`app.static()` and build it like a field widget bundle (`herp-widget/vite`); `react` and
`herp-ui` come from the host. The panel gets `PalettePanelProps` from herp-widget:

- `question`: the text typed when the entry was chosen; empty for `/note` alone or the row "Continue".
- `via`: how the entry was chosen: `"search"` from a normal search ("<label>: <text>", the start of
  something new), `"command"` by its command (`/note`, with or without text, carrying on), or
  `"resume"` by the row "Continue" (going back, no text).
- `openedAt`: when the entry was chosen. A new value while the panel is mounted means it was chosen
  again: take the new `question` and `via` as a new request.
- `appFetch(path, init?)`: a `fetch` against the app's own api (`/apps/<app>/api` + `path`), as the user.
- `notify()`: there is something new. While the palette is closed, its search field shows a dot.
- `close()`: close the panel and go back to an empty search (so a reflex Enter does not ask again).
- `hide()`: close the palette and keep the panel, for example after a record link in it opened the record.
- `setResume(label | null)`: while the search is empty, the palette lists a row "Continue: <label>" at
  the top that opens this panel with an empty question. The host keeps the label for the browser
  tab (sessionStorage, by entry), also after the panel was unmounted; `null` removes the row. No row
  shows once the app or the entry is gone for the user.
- `visible`: false while the palette is closed.

The panel stays mounted, hidden, while the palette is closed (by the user or by `hide()`), so a running answer goes on, and
Cmd+K shows the same panel again within 5 minutes of the last close. After that the palette opens on an
empty search with your "Continue" row, and the panel is unmounted as with the back button (not through
`close()`). Going back to the search or `close()` unmounts it, so keep what
must survive that (a conversation) in the panel's own storage, for example sessionStorage. Whether
the app is ready to answer is the panel's business: it shows its own message. The example in
[examples/simple_app](https://github.com/herp-app/herp-app/tree/main/packages/herp-app/examples/simple_app) has an entry with a small panel written as a plain
ES module.

## Reading your settings

The settings an admin sets for the app in herp (the `settings` block of the manifest) are read with
`app.settings()`. A `secret` setting comes with its plain value. Only the app itself gets it, with
its own api key on `GET /api/apps/self/settings`, and the core writes each read to its system log.

```ts
import { AppSettingsError } from "herp-app";

interface SmbSettings { share: string; user: string; password: string }

app.onReady(async () => {
    try {
        // The core marks the app installed before it starts the container, so this works
        // already at the first boot.
        const settings = await app.settings<SmbSettings>();
        await connectShare(settings.share, settings.user, settings.password);
    } catch (error) {
        if (error instanceof AppSettingsError) {
            // The message names the problem, never a value.
            console.error(`No settings (${error.reason}): ${error.message}`);
            return;
        }
        throw error;
    }
});
```

- **Read on demand.** Every call asks the core, past the connector's GET cache, and the SDK keeps
  nothing. Read them again when you need them (for example before each job) instead of once at
  startup.
- **Act when an admin saves them.** `app.onSettingsChanged(handler)` runs the handler each time an
  admin saves the settings in herp, also when only a secret changed. Use it for work that cannot wait
  for the next read, for example a config file a sidecar reads from a shared volume:

  ```ts
  async function writeSambaConfig() {
      const settings = await app.settings<SmbSettings>();
      await writeFile("/shared/smb.conf", sambaConfigOf(settings));
  }

  app.onReady(writeSambaConfig);              // at start, the core does not try again
  app.onSettingsChanged(writeSambaConfig);    // and each time an admin saves
  ```

  The core sends a `POST /install/settings-changed` on the core-facing port, signed with the api
  key the app holds now (the same scheme the app signs its calls to the core with). The SDK checks
  the signature and the date and answers 401 to anything else. So only a caller that holds the
  app's current key can trigger the handler. `POST /install` still takes new credentials without a
  check, so keep the core-facing port inside the core's network. The call carries no value and no
  secret. It holds only the app's hid and the time (`{ app, changedAt }`). Read the values in the
  handler with `app.settings()`. The SDK answers 204
  at once and runs the handlers after that. A handler that throws is logged and does not reach the
  core. Without a handler the call is answered and nothing else happens.

  It is best effort. The core tells only an app that runs, waits at most five seconds and does not
  try again. An app on an older SDK has no such route. The core skips it without a warning. A save
  never fails because of it, and an app that did not take the call is a warning in
  the core's system log. So read the settings at start as well, as above.
- **Keep the values in memory only.** Never put them into `app.configuration`: its `save()` writes
  config.json. Never log them.
- **No waiting at the first boot.** The core marks the app installed before it hands over the
  credentials and before it starts the container. So a read in `onReady` works at the first boot,
  and a read asks the core only once.
- **A read can fail** with an `AppSettingsError` (exported by `herp-app`) whose `reason` says why:

| reason | when | what to do |
|---|---|---|
| `notInstalled` | no credentials yet, or the core answers 401, for example after an uninstall | without credentials, read in `onReady` or later. After a 401 the app is not installed, and reading again does not help |
| `refused` | 403, the key is not the app's own | nothing the app can fix |
| `invalid` | 400, the stored values do not fit the schema. The message is the core's own. It names the setting and the rule, never a value | an admin fixes them on the app page |
| `failed` | anything else, for example the core is not reachable | retry |

## Time in the zone of the tenant

An app runs in a container whose clock is usually UTC. "Today", the start of a day or a time as
text depend on a time zone, and that is the zone of the tenant. `app.time()` loads it once and
gives the functions of `herp-times` with the zone already set. After the one `await` they are
synchronous.

The app has to declare this entry in manifest.yml, so the operator sees it in the install review:

```yaml
permissions:
  - label: Tenants
    type: allow
    schema: Content__system__tenants
    actions: [read]
```

```ts
node.onExecute(async ({ inputs }) => {
    // inside a node this is the zone of the job's tenant
    const time = await app.time();

    const today = time.today();                            // "2026-03-29"
    const { start, end } = time.dayBounds(today);          // first moment of today and of tomorrow
    const due = time.toInstant("2026-03-30T09:00");        // a Date
    const local = time.toLocal(inputs.createdAt);          // "2026-03-29T00:30"
    const text = time.format(due, "dd.MM.yyyy HH:mm");     // "30.03.2026 09:00"
    const long = time.format(due, { dateStyle: "long" }, "de-DE");

    return { outputs: { today, text, long } };
});
```

- **Which tenant.** `app.time(tenant)` takes the tenant hid you name. `app.time(null)` takes the
  default tenant (the oldest one). Without an argument it takes the tenant of the work in progress
  (a node's job, or `runInTenant`), else the default tenant. App routes run without a tenant, so
  there it is the default tenant unless you name one.
- **Another zone.** Every function takes a zone as the last argument, for example
  `time.today("America/New_York")` or `time.format(due, "HH:mm", "en-US", "Asia/Tokyo")`.
- **`zone` and `source`.** `time.zone` is the zone in use. `time.source` is `"tenant"`, or
  `"fallback"` when the tenant has no valid zone. Then the zone is `FALLBACK_TIME_ZONE` of
  herp-times, which is `"UTC"`, and the app logs it once for that tenant. The zone of the process is
  never used.
- **`format`** takes a pattern (`y yy yyyy`, `M MM MMM MMMM`, `d dd`, `H HH h hh`, `m mm`, `s ss`,
  `S SS SSS`, `a`, `E EE EEE EEEE`, `xxx XXX`, text in single quotes) or Intl options. Another letter
  throws. The locale is `en-US` when you give none.
- **Kept for 10 minutes.** All tenants come with one request and are kept about 10 minutes. After
  that `app.time()` answers at once with the zones it has and loads them again in the background, so
  a core that does not answer does not block it. Calls at the same time share the request. A tenant
  hid the app does not know yet causes one reload, and that call waits for it. When a reload fails,
  the app keeps the zones it has and logs it once. The built-in task "Clear Cache" forgets them.
- **In specs** `createAppTime(zone, { now })` (exported by `herp-app`) gives the same object with
  a clock you set.
- **It can fail** with an `AppTimeError` whose `reason` says why:

| reason | when | what to do |
|---|---|---|
| `notDeclared` | the manifest has no `Content__system__tenants` with `read`. No request was sent | add the entry above |
| `notInstalled` | no credentials yet, or the core answers 401 | call it in `onReady` or later |
| `refused` | 403, the core does not let the app read tenants, for example the operator did not grant the entry | the message names the entry, grant it on the app page |
| `unknownTenant` | the tenant hid is not in the list of the core, also after a reload | check the hid |
| `failed` | anything else when nothing was loaded yet, or when the reload for an unknown tenant hid fails, for example the core is not reachable | retry |

## Finding your sidecars

A sidecar is a container the core starts next to the app, declared under `sidecars` in
manifest.yml. The core tells the app where each one is reached when it starts the container.
`app.sidecar(name)` reads that:

```ts
interface PdfSettings { gotenbergUrl?: string }

const settings = await app.settings<PdfSettings>();
// An own Gotenberg in the settings wins, else the sidecar the core started.
const url = settings.gotenbergUrl || app.sidecar("gotenberg")?.url;
```

- **What you get.** `{ host, port, url }`. `host` is the container name of the sidecar in the
  network of the app. `port` and `url` (`http://<host>:<port>`) are only there when the manifest
  gives the sidecar a port.
- **No address** (`undefined`) when the core did not start the sidecar: an admin switched an
  optional one off, the core does not run the app, or it runs as a local dev process. Fall back to
  a setting then, like above.
- **Don't put the address into a setting.** It is fresh at every start and follows the alias of
  the app and the admin's choice. A stored address would win over the sidecar even after it moved.
- **A typo throws.** A name the manifest does not declare is a mistake in the code, so
  `app.sidecar()` throws instead of returning nothing.
- Under the hood it reads `HERP_SIDECAR_<NAME>_HOST` and `HERP_SIDECAR_<NAME>_PORT`. Code without a
  `HerpApp` (a pure function, a spec) can use `sidecarAddress(name, env)` with its own env.

## Handing a produced file to the core

A node that produces a file (a rendered document, an export) parks it and publishes a small
reference instead of the bytes:

```ts
const node = app.node({ name: "render", label: "Render document" });

node.onExecute(async ({ inputs }) => {
    const pdf = await renderSomething(inputs);          // Buffer or Readable
    return { outputs: { pdf: await app.file(pdf, { filename: "offer.pdf", contentType: "application/pdf" }) } };
});
```

The workflow then wires that output into the core's **Add asset** node
(`workflow/data/addAsset`), which fetches the bytes from the app, stores them as an asset under
the job's identity and optionally attaches the asset to a record's field. Two consequences worth
knowing:

- **The job context stays small.** It carries a handle, not a document, so a batch of renders does
  not bloat job storage.
- **The app needs no asset permissions.** The core does the writing, so nothing in the manifest has
  to ask for `Asset` create.

Parked files live on disk for 15 minutes by default (`ttlMs` to change it) and are served on the
core-facing listener only, gated by a per-file token. They are dropped by expiry, never on read —
the engine may re-execute a node after a runner reclaim, and that re-run has to find the same file.

## Telling the core which documents you render

An app that renders block documents (the package `herp-blocks`: a PDF template, a mail template)
declares one **document type** per renderer. A document type says which blocks the renderer draws
and what it can do. The core gets it with the registration, like the workflow nodes, and offers the
document types of the installed apps under `GET /api/blocks/documentTypes`.

```ts
import { blockTypes, defineDocumentType } from "herp-blocks";

const { text, image, table } = blockTypes;

export const offer = defineDocumentType()({
    _hid: "BlockDocumentType.<hid>",      // the hid from `herp-cli hid`
    name: "print.example.com/offer",      // <app name>/<name>, the app name as in manifest.yml
    label: "Offer",
    capabilities: ["stylesheet"],         // what the renderer can do, see CAPABILITIES in herp-blocks
    blocks: { text, image, table },       // the blocks the renderer draws
});

app.documentType(offer);                  // before app.app.start()
```

- **The name starts with the name of your app**, not with its bundle. Several apps can share a
  bundle, the name of an app is unique in a herp system.
- **One document type per renderer.** An app that renders a PDF and a label declares two.
- **Your renderer is checked against it.** Declare the renderer map as
  `satisfies BlockRenderers<typeof offer, [Scope], string>` and a block you list without drawing
  it fails the build. `renderBlock(offer, renderers, block, scope)` hands a block to its renderer,
  `validateBlocks(blocks, { documentType: offer })` checks a stored document.
- **`app.documentType` fails at start** for what the core would refuse: a name that is not of this
  app, a name or a hid used twice, one block name for two different blocks.

A block of your own is an interface, a descriptor and an entry in the document type. Its type
carries the name of the app, so it can never meet a block of `herp-blocks`:

```ts
import type { Bound, IBlock, IBlockBase, IBlockTypeDef } from "herp-blocks";
import { blockBase, blockTypes, defineDocumentType } from "herp-blocks";

interface IStampBlock extends IBlockBase {
    type: "print.example.com/stamp";
    text: Bound;
}

const stamp = {
    _hid: "BlockDesignerType.<hid>",
    label: "Stamp",
    icon: "approval",
    props: { ...blockBase, text: { kind: "bound", label: "Text", required: true } },
} as const satisfies IBlockTypeDef<IStampBlock>;

// The union of the block interfaces is given, because the document type holds own blocks.
export const offer = defineDocumentType<IBlock | IStampBlock>()({
    _hid: "BlockDocumentType.<hid>",
    name: "print.example.com/offer",
    label: "Offer",
    capabilities: ["stylesheet"],
    blocks: { text: blockTypes.text, "print.example.com/stamp": stamp },
});
```

Reading the registry needs the right `BlockDocumentType` with the action `read`. No role has it by
itself. An app that wants to read it asks for it in the `permissions` of its manifest. Your own
document types you know from your code, so most apps do not need it.

## The Dockerfile contract

`WORKDIR` is where the core looks: it reads `manifest.yml` and the shipped folders out of the
image — without running it — from the image's working directory, and it bind-mounts the app's
persistent `configuration/` folder there. Copy the manifest and the shipped folders into the
`WORKDIR`, and read [apps/herp-apps/invoice/Dockerfile](https://github.com/herp-app/herp-app/blob/main/apps/herp-apps/invoice/Dockerfile)
for the layering that makes rebuilds fast.

## The loop

### Develop from a checkout — no container

The fastest loop needs no image at all: run the process directly, next to its manifest, against a
local core.

```
cd my-app
tsx watch src/index.ts        # or: pnpm dev, if the package defines it
```

On start the process registers itself at the core (`http://localhost:5050` by default) and appears
under Apps as an *external* app — one whose process is yours, not the core's. Install it
there once: the core asks the running process what it ships (`GET /install`), you review, and the
credentials arrive over `POST /install` — the SDK persists them into `configuration/config.json`
next to the manifest and fires `onReady`. Git-ignore that folder; it is this instance's, never the
repository's.

From then on the loop is just saving: `tsx watch` restarts on every change, the restart
re-registers, and label, version and endpoints refresh on the record immediately. No redeploy, no
image, no registry.

Where things are is configuration, not convention — all optional:

| | default | override |
|---|---|---|
| core address | `http://localhost:5050` | `HERP_API_HOST` / `HERP_API_PORT` env, or `app.connection` in config.json |
| own port | `6100` | `app.server.port` in config.json |
| public port | `7100` | `app.server.publicPort` in config.json — only listened on with public routes |
| registered host | `localhost` | `HERP_APP_HOST` env |

Changes to the *shipped* config folder follow the same rule as everywhere: the version decides.
Bump the manifest version, let the restart re-register it, and the update appears — or use
"Reapply configuration" on the manage page while the package still matches what was installed.

### Run it the way it ships — the image

**First run:** build the image and push it to a registry the core's host can reach (an internal
one counts — the add flow always pulls, a tag that only exists in your local daemon is not
enough). Then add it in herp (Apps → Add): the core pulls it, reads the package, and the
operator reviews and installs. Nothing of your code executes before the install: credentials are
written into the mount first, the container starts last.

**Daily loop (code):** rebuild the image under the same tag, then **Redeploy** on the app's
manage page — the container is recreated from the image as it is on the host. Same version, no
review, no update: a redeploy changes nothing about what is installed.

### Ship a change — either way

1. Change the `config/` files to the new state.
2. If something existing changes — a renamed entity or field, a backfill, a data move — copy the
   migration in and version it. A renamed entity or field keeps its hid in `config/`.
3. Add `releases/<version>.md`.
4. Raise `version:` in the manifest. One commit, all four.

The operator sees the update, reads exactly your note, reviews per object what changes, and
applies: migrations first (renames, removes, type changes and data moves act on the old shape),
then the state, then a candidate container
proves the new version boots before the old one is replaced.

**Drift repair:** the manage page's "Reapply configuration" puts the delivered state back — under
the consent already given; a changed package is refused and goes through an update.
