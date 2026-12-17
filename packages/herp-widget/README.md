<p align="center">
  <a href="https://herp.app"><img src="https://raw.githubusercontent.com/herp-app/herp-app/main/docs/assets/herp-logo.png" alt="herp" width="96" height="96"></a>
</p>

# herp-widget

Field widgets an app ships as ESM bundles. The herp web app loads them at runtime and renders them
like built-in widgets: same props, same form hooks, same theme — no iframe, no postMessage.

## How it fits together

1. **Declare** the widget type as a configuration document in the app's `config/fieldWidgetTypes/`
   folder (see `examples/config/*.fieldWidgetType.yml`). It is applied with the app's installation
   like every other configuration; the `source` block says which app serves the bundle, the path
   under the app's UI root and the export holding the component. One document per widget and
   direction (`widgetType: input | display`); one bundle may carry several exports.
2. **Build** the bundle with the preset from `herp-widget/vite`
   (`examples/vite.widgets.config.ts`): every shared module stays a bare import, the file names are
   stable, MUI deep imports and herp-ui subpath imports are refused.
3. **Serve** the output folder from the app: `await service.static({ root: "build/ui/widgets" })`
   (herp-app). The core proxies `/apps/<safeName>/ui/widgets/<file>` to it without authentication.
4. **Use** it: the widget type appears in the designer's widget chooser for its field type, with the
   settings form from `configurationSchema`; fields and forms reference it by its hid.

At runtime the host publishes an import map: `react`, `@mui/material`, `@tanstack/react-query`,
`jotai`, `@emotion/*`, `herp-ui`, `herp-times` and `herp-widget` itself resolve to the host's own
instances under `/herp-shared/`. The `herp-widget` module is the host's implementation of
`HerpWidgetRuntime` (`src/contract.ts`): form hooks, data context, display zone, translation,
configuration queries, the app API client. Import it like any module; nothing of it ends up in the
bundle.

## Writing a widget

```tsx
import { useFormField, useAppQuery, T, type InputWidgetProps } from "herp-widget";
import { HERP_WIDGET_API_VERSION } from "herp-widget/version";

export const widgetApiVersion = HERP_WIDGET_API_VERSION;

export default function PriceInput(props: InputWidgetProps<{ unitPrice?: number }, { appName?: string }>) {
    const qty = useFormField("qty");
    // …
    props.onChange({ ...props.value, unitPrice: 12.5 }, props.path);
}
```

- Export the component (`default` or a named export the type's `source.export` names) and
  `widgetApiVersion`; the host refuses a bundle built for another major.
- Import MUI from `@mui/material` (or `/styles`, `/utils`); icons from `@mui/icons-material/<Icon>`
  are bundled and share the host's MUI through `@mui/material/utils`.
- Import herp-ui (the host's component kit, shared next to MUI during the transition) from
  `herp-ui` only, `herpTokens` included; the host loads the kit's stylesheet. Style your own
  layout with CSS Modules (see "Styling a widget"). Add `herp-ui` as a devDependency: the bundle
  never contains it, but the type check needs its types. herp-widget names it as an optional peer
  dependency in the version the host ships, so a mismatch shows up on install.
- Show dates and times in the display zone, never in the browser zone (since 1.5.0). Take the zone
  from `useDisplayTimeZone()` (the user's zone, else the tenant's, else `"UTC"`) and pass it to the
  functions of `herp-times`, for example `formatInZone(value, zone, "en-US", "dd.MM.yyyy HH:mm")` or
  `todayIn(zone)`. Pass `"en-US"` with a pattern to look like the host (month and day names stay
  English). The runtime has no locale hook. Do not use `toLocaleString()` or the local `Date` getters for display: they read
  the browser zone. Import `herp-times` from `herp-times` only (the host shares it) and add it as a
  devDependency for its types, like `herp-ui`.
- Call the app's own API with `useAppQuery` / `createAppApi`; both authenticate as the current user.
- Read an answer that arrives in pieces (a server-sent event stream) with
  `appFetch(appName, path, init?)`: a `fetch` against the app's API that sends the user's token and
  returns the `Response` untouched, so the widget reads `response.body` itself. Pass a `signal` to
  end the stream. (Since 1.6.0. A widget that must also run on an older host imports the namespace,
  `import * as herpWidget from "herp-widget"`, and checks `typeof herpWidget.appFetch === "function"`
  before it streams.)
- Diagnostics go through `useSystemLogMessage`, never a notification.
- Widgets, also of different apps, share a passing state through a widget channel (since 1.7.0):
  `useContextChannel(namespace)` reads its entries, `useSetContextChannel(namespace)` gives a
  callback `(entry, value)` that sets one entry, or removes it with `null`. A channel is a
  namespaced key in the data context; inside a form it belongs to that form instance. It is never
  saved and never synced. The app that names the namespace documents the shape of its entries,
  and a widget writes only its own entry (for example `<app hid>:<key>`) and removes it when it
  unmounts. Example: ordermanagement's price widget waits while a price provider says it computes.
- A widget that shows a computed value leads to the record behind it with `useOpenRecord()(hid)`:
  the host shows the entity's default display in a modal over the current tab (`mode: "tab"` /
  `"pane"` open it elsewhere). The widget never renders another entity's display itself.
- A widget that loads a file (from its app) shows it with `useOpenFile()({ blob, filename })`: the
  host opens it in the viewer assets open in — pictures, PDF, video, audio and text, with a
  download button — and downloads a type the browser cannot show. Text is shown as plain text; an
  html file never runs. (Since 1.3.0.)
- Draw no frame of your own: the host frames an input widget with the field's label and
  description — a card for a document field, a fieldset (label above, no visible frame) for any other, or what the
  widget type's `frame` and the instance's `frame` / `hideLabel` say — and labels a display
  widget like every core display (`displayLabel`). `OutlinedFieldset` stays available for groups
  inside a widget. (Widgets built against 1.1.0 that framed themselves show a double frame until
  they drop it.)
- To let the user point at another field of the same form (a "pick" mode), listen for a click in
  the capture phase and read `closest("[data-field-path]")`: the host marks every rendered field
  with its path (`calculationBlocks.0.blocks.1.size.width`), which is unique per instance where
  the field hid is not. `useFormAllFields()` turns the path into values and labels; items of a
  `multiple` with `stableItemIds` carry their id at `<item path>._hid`.

## Styling a widget

Build the widget from herp-ui parts first (`Stack`, `Grid`, `Text`, `Table`, …). What they do not
cover, the widget styles with a **CSS Module** next to the component:

```tsx
import styles from "./PriceTable.module.css";

export function PriceTableInput(props: InputWidgetProps<PriceTable>) {
    return <div className={styles.grid}>…</div>;
}
```

```css
/* PriceTable.module.css */
.grid {
    display: grid;
    grid-template-columns: minmax(0, 2fr) repeat(3, minmax(0, 1fr));
    gap: var(--herp-space-2);
}
```

`defineWidgetConfig` (`herp-widget/vite`) takes care of the rest (since 1.4.0):

- **Bundled.** The CSS goes into the widget's JS and is injected into the host once, as a `<style>`
  element, when the widget loads. No CSS file is left next to the bundle: the host never loads one.
- **Scoped to the app.** Class names become `<app>_<class>_<hash>`, `<app>` from the `name` of the
  app's package.json (or the `appName` option), so two apps never share a class.
- **Layered.** The CSS sits in the `herp.widgets` layer, after the kit's layers: a widget may style
  the kit parts it renders, but never anything outside its own classes.

Rules:

- **CSS Modules only** (`*.module.css`). The build refuses a plain stylesheet (`import "./x.css"`):
  global CSS would style the whole host. `herp-ui/styles.css` is allowed and stays empty (the host
  loads the kit's stylesheet).
- **Tokens only** for colours, spacing, radii, shadows and type: `var(--herp-*)`, so dark mode and
  the density follow the host. The repo's `lint:css` checks the widget CSS of the herp apps.
- **Types:** add `"vite/client"` to `types` in the widget tsconfig, so `import styles from
  "./x.module.css"` is typed.
- No `sx`: herp-ui parts take props, not style objects; a one-off value (a fixed width) may go into
  `style` with a token variable.

## A palette panel

An app can also add an entry to the search palette (Cmd+K) with `app.paletteEntry(...)` of
herp-app. Choosing the entry opens a panel inside the palette. The panel is built and served like a
widget bundle, but it is no field widget: its props are `PalettePanelProps` (`src/contract.ts`).

```tsx
import type { PalettePanelProps } from "herp-widget";
import { HERP_WIDGET_API_VERSION } from "herp-widget/version";

export const widgetApiVersion = HERP_WIDGET_API_VERSION;

export default function AskPanel({ question, via, openedAt, appFetch, notify, close, hide, setResume, visible }: PalettePanelProps) {
    // question is empty when the entry was chosen without text ("/note" alone, or "Continue: …").
    // via says how: "search" (a normal search, start something new), "command" (by its command,
    // carry on) or "resume" (the row "Continue"). A new openedAt while mounted is a new request.
    // appFetch("/turns", { method: "POST", body }) reaches /apps/<app>/api/turns as the user.
    // notify() puts a dot on the search field while the palette is closed; close() goes back to an empty search.
    // hide() closes the palette and keeps the panel, e.g. after a record link opened the record.
    // setResume("Why is order 4711 late?") lists "Continue: Why is order 4711 late?" while the search
    // is empty; setResume(null) removes it.
}
```

An entry with a `command` (`app.paletteEntry({ ..., command: "note" })`) is listed after a `/`:
`/` alone lists every command, `/note` alone opens the panel with an empty question, and
`/note some text` puts the entry at the top with the question "some text". The host keeps the
`setResume` label for the browser tab, keyed by the entry, and shows no row once the app or the
entry is gone for the user.

The host keeps the panel mounted, hidden, while the palette is closed (by the user or by `hide()`), and unmounts it when the
user goes back to the search or the panel calls `close()`. Cmd+K shows the hidden panel again within 5 minutes of the last
close; later the palette opens on an empty search and unmounts the panel as the back button does, so keep a running
answer in the panel's own storage. A bundle that cannot be loaded, or a panel that throws, shows a
one-line message in its place.

## Behaviour when things go wrong

The field never breaks: if the app is not installed, the bundle cannot be loaded, the export is
missing, the version does not match or the widget throws, the host shows a one-line notice and the
field type's default widget, so the data stays visible and editable.

## Limitations (v1)

- `hasDataInput` / `rendersDocument` are false for app widgets (read before the bundle is loaded).
- No HMR: rebuild (`vite build --watch`) and reload. Changing the type document needs an app
  update; changing code does not.
- Not shared yet: `@mui/x-*`, `@mui/lab`, `jotai/utils`, `react-router`.

## Package layout

| Export | Content |
|---|---|
| `herp-widget` | The runtime contract as declarations (types only; provided by the host). |
| `herp-widget/contract` | `HerpWidgetRuntime` and helper types. |
| `herp-widget/version` | `HERP_WIDGET_API_VERSION`, `apiMajor`. |
| `herp-widget/shared` | The shared-module list and the import map. |
| `herp-widget/runtime` | `createAppApi`, `useAppApi`, `useAppQuery`, `appFetch` (real code, also used by `herp-app/ui`). |
| `herp-widget/vite` | `defineWidgetConfig`, `muiDeepImportGuard`, `herpUiDeepImportGuard`, `deepImportError`. |

`pnpm --filter herp-widget test` builds, runs the specs and type-checks the examples against the built contract.
