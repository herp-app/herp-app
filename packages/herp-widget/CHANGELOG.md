# herp-widget

## 2.0.1

### Patch Changes

- 50ed67b: 📖 Every package has a README on npm, with what it is for and an example.
- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-times@0.1.1
  - herp-ui@0.2.1

## 2.0.0

### Minor Changes

- 13489d2: 🔍 An app can add an entry to the search palette (Cmd+K). While you type, it shows as "<entry>: <your text>". Choosing it opens the app's panel inside the palette, with a button back to the search. Close the palette and the panel keeps working; Cmd+K shows it again within 5 minutes. Later, Cmd+K opens an empty search with the row "Continue: …". A dot on the search field says the panel has something new.
  🔍 Users see the palette entries of an app only when they may read that app (the right "List apps", which a role may limit to some apps).
  🔍 `app.paletteEntry({ name, label, icon?, description?, entry, export? })` in herp-app sends the entry with the registration, like tasks and nodes. The core keeps it on the app record as a `paletteEntry` endpoint and refuses an entry path outside the app's UI root and two entries with one name. The SDK refuses a bad path already when the entry is declared.
  🔍 New route `GET /api/apps/palette-entries` answers the entries of the installed apps the user may read, with the url of each panel bundle. herp-types has `IAppPaletteEntryEndpoint`, `IAppPaletteEntryConfiguration` and `IAppPaletteEntry`.
  🔍 herp-widget has `PalettePanelProps`, the props of a panel: `question`, `appFetch(path, init?)` bound to the app, `notify()`, `close()`, `hide()` (closes the palette and keeps the panel) and `visible`. The web loads the panel with the loader of the app widgets.
  🔍 A palette entry of an app may have a command. Type `/` to list the commands, `/ask` to open its panel, or `/ask some text` to ask at once (it is the first hit, so Enter runs it). While the search starts with `/`, the palette lists only commands.
  🔍 The entries of apps are the first rows of a search (only a calculator result stays above), so Enter runs them. The chip "Apps" lists only them; it and the type chips exclude each other. A command may be typed in any case and in part: `/no text` lists every command it begins.
  🔍 A panel can leave a row "Continue: …" for the browser tab. While the search is empty, the palette lists it at the top and opens the panel again with it.
  🔍 `app.paletteEntry(...)` takes an optional `command`, a short lowercase word (`isValidPaletteCommand` in `herp-types/utils`: a letter, then letters, digits and `-`, at most 24). The SDK and the core refuse a bad one and one used twice by the same app; two apps may share one. `GET /api/apps/palette-entries` returns it.
  🔍 `PalettePanelProps.setResume(label | null)` sets or removes the panel's row "Continue: <label>". The web keeps the labels for the tab in sessionStorage (`herp.palette.resume`, by entry id) and lists only those whose entry the user still gets. `question` is empty when the entry was chosen without text.
  🔍 Palette sources and app entries are ordered by weight, higher lists higher: the source's `weight` (replaces `priority`, which listed lower numbers first) or an item's own `weight`. Built-ins: calculator 900, navigation 400, records 300. `app.paletteEntry(...)` takes an optional `weight`, a whole number from 0 to 800 (`isValidPaletteWeight` in `herp-types/utils`), 500 when empty; the SDK and the core refuse other values and the route returns it.
  🔍 A panel's `close()` goes back to an empty search; the back button keeps the search. Both ask the sources again, so a "Continue" row is never stale. A hidden panel left for more than 5 minutes (counted from the last close of the palette) is unmounted on the next open the way the back button does it, and the search starts empty. The hits of the sources a search does not ask (slash mode) are dropped.
  🔍 `PalettePanelProps` has `via` (`"search"`, `"command"` or `"resume"`: how the entry was chosen) and `openedAt` (when; a new value while the panel is mounted is a new request). The palette stamps each choice of an item with a panel; the host passes both on.
  🔍 A palette source may set `emptyQuery` (it is asked for an empty search, the others are not) and `slashQuery` (while the search starts with `/`, only these sources are asked).
  🔍 A palette source may set `prepare(ctx)`, called each time the palette opens. The app entries use it to read the entries ahead, so the first keystrokes show the app rows at once. The entries stay in react-query's cache for the life of the tab. After a failed read, no keystroke reads them again for a minute; the next opening of the palette does.
  🔍 An arrow key pressed before the results are there keeps the first row chosen, so Enter runs it once the rows come.
  🔍 herp-ui Dialog takes `keepMounted`, as in MUI: the closed content stays mounted and hidden.
  🔍 The example app of herp-app (examples/simple*app) has a palette entry with a small panel written as a plain ES module.
  🐛 A new registration replaces the stored endpoints of an app as a whole. Before, the endpoints were merged by position, so a field the new code left out (an icon, a timeout) stayed, and after a removed or moved endpoint one took fields of the endpoint that stood at its place before.
  🔒 The bundle path of an app widget type and of a palette entry may only hold letters, digits, `.`, `*`, `-`and single slashes, with no`.`or`..`segment. An escaped`%2e%2e`, `?`and`#`are refused. The rule is`isValidWidgetEntry`in`herp-types/utils`.
- a681616: 🕒 Every user can set an own time zone in the profile. Empty means the time zone of the tenant. Dates and times show in this zone everywhere in the app, no longer in the zone of the browser. A changed zone or language works right after saving the profile, without reloading the page.
  🕒 The date field picks a day in the user's zone, and a changed day keeps the time of day of the stored value.
  🕒 New internal package `herp-times`: the shared time core (zone rule with `UTC` as last fallback, `todayIn`, `dayBounds`, `toInstant`, `toLocal`, `formatInZone` with the date-fns patterns herp uses). It never reads the zone of the process or the browser.
  🕒 herp-app: `const time = await app.time(tenant?)` gives the time functions with the tenant's zone already set. The app needs `Content__system__tenants: read` in its manifest.
  🕒 herp-widget 1.5.0: `herp-times` is a shared module, and the runtime has `useDisplayTimeZone()`. A widget formats dates with both and never with the browser zone.
- 13489d2: ✨ Widget API 1.6.0: `appFetch(appName, path, init?)` is a `fetch` against an app's own API (`/apps/<app>/api`). It sends the user's token, asks for a new one once on a 401 and returns the `Response` untouched. Use it for answers that arrive in pieces, like a server-sent event stream; `createAppApi` (axios) only hands out a complete answer.
  A widget that must also run on an older host (widget API before 1.6.0) imports the namespace (`import * as herpWidget from "herp-widget"`) and checks `typeof herpWidget.appFetch === "function"` before it streams. A named import of `appFetch` keeps the bundle from loading on an older host.
  A new spec pins that the core's app proxy passes an answer on piece by piece and keeps the stream headers.
- 3e52184: ✨ Widget API 1.7.0: widget channels. `useContextChannel(namespace)` reads the entries of a namespaced key in the data context, `useSetContextChannel(namespace)` sets one entry or removes it with `null`. Widgets, also of different apps, share a passing state this way, for example "a price provider is computing". Inside a form the channel belongs to that form. It is never saved and never synced.
  A widget that must also run on an older host imports the namespace (`import * as herpWidget from "herp-widget"`) and checks `typeof herpWidget.useContextChannel === "function"`.
  🩹 A select or a menu inside a modal opens and takes a click again. Before, the modal pulled the focus back and closed it at once.
  🔍 A test aid: with `herp.debugWidgets` set to "1" in the browser's local storage, every field placement of a layout gets a coloured frame naming the field and the widget it renders.

### Patch Changes

- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [21a928d]
- Updated dependencies [716faa0]
- Updated dependencies [96e148c]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-ui@0.2.0

## 1.1.1

### Patch Changes

- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0

## 1.1.0

### Minor Changes

- cd35744: 🎨 A widget can style itself with CSS Modules (widget API 1.4.0). `defineWidgetConfig` bundles every `*.module.css` the widget imports into its JS, which injects it into the host once when it loads; no CSS file is left next to the bundle. Class names are scoped to the app (`<app>_<class>_<hash>`, from the package name or the new `appName` option), and the CSS sits in the `herp.widgets` layer after the kit. A plain stylesheet import is refused (it would style the whole host); `herp-ui/styles.css` stays empty. See "Styling a widget" in the README.
  📦 `herp-ui` is an optional peer dependency in the version the host ships; a widget that imports it adds it as a devDependency for its types.

### Patch Changes

- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [6759d10]
  - herp-types@0.2.0

## 1.0.3

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1

## 1.0.2

### Patch Changes

- Updated dependencies [61e0081]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [66a8734]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [5cee604]
  - herp-types@0.1.0

## 1.0.1

### Patch Changes

- herp-types@0.0.2
