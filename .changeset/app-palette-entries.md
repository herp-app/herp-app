---
"api": minor
"web": minor
"herp-types": minor
"herp-app": minor
"herp-widget": minor
"herp-ui": minor
---

user: 🔍 An app can add an entry to the search palette (Cmd+K). While you type, it shows as "<entry>: <your text>". Choosing it opens the app's panel inside the palette, with a button back to the search. Close the palette and the panel keeps working; Cmd+K shows it again within 5 minutes. Later, Cmd+K opens an empty search with the row "Continue: …". A dot on the search field says the panel has something new.
admin: 🔍 Users see the palette entries of an app only when they may read that app (the right "List apps", which a role may limit to some apps).
dev: 🔍 `app.paletteEntry({ name, label, icon?, description?, entry, export? })` in herp-app sends the entry with the registration, like tasks and nodes. The core keeps it on the app record as a `paletteEntry` endpoint and refuses an entry path outside the app's UI root and two entries with one name. The SDK refuses a bad path already when the entry is declared.
dev: 🔍 New route `GET /api/apps/palette-entries` answers the entries of the installed apps the user may read, with the url of each panel bundle. herp-types has `IAppPaletteEntryEndpoint`, `IAppPaletteEntryConfiguration` and `IAppPaletteEntry`.
dev: 🔍 herp-widget has `PalettePanelProps`, the props of a panel: `question`, `appFetch(path, init?)` bound to the app, `notify()`, `close()`, `hide()` (closes the palette and keeps the panel) and `visible`. The web loads the panel with the loader of the app widgets.
user: 🔍 A palette entry of an app may have a command. Type `/` to list the commands, `/ask` to open its panel, or `/ask some text` to ask at once (it is the first hit, so Enter runs it). While the search starts with `/`, the palette lists only commands.
user: 🔍 The entries of apps are the first rows of a search (only a calculator result stays above), so Enter runs them. The chip "Apps" lists only them; it and the type chips exclude each other. A command may be typed in any case and in part: `/no text` lists every command it begins.
user: 🔍 A panel can leave a row "Continue: …" for the browser tab. While the search is empty, the palette lists it at the top and opens the panel again with it.
dev: 🔍 `app.paletteEntry(...)` takes an optional `command`, a short lowercase word (`isValidPaletteCommand` in `herp-types/utils`: a letter, then letters, digits and `-`, at most 24). The SDK and the core refuse a bad one and one used twice by the same app; two apps may share one. `GET /api/apps/palette-entries` returns it.
dev: 🔍 `PalettePanelProps.setResume(label | null)` sets or removes the panel's row "Continue: <label>". The web keeps the labels for the tab in sessionStorage (`herp.palette.resume`, by entry id) and lists only those whose entry the user still gets. `question` is empty when the entry was chosen without text.
dev: 🔍 Palette sources and app entries are ordered by weight, higher lists higher: the source's `weight` (replaces `priority`, which listed lower numbers first) or an item's own `weight`. Built-ins: calculator 900, navigation 400, records 300. `app.paletteEntry(...)` takes an optional `weight`, a whole number from 0 to 800 (`isValidPaletteWeight` in `herp-types/utils`), 500 when empty; the SDK and the core refuse other values and the route returns it.
dev: 🔍 A panel's `close()` goes back to an empty search; the back button keeps the search. Both ask the sources again, so a "Continue" row is never stale. A hidden panel left for more than 5 minutes (counted from the last close of the palette) is unmounted on the next open the way the back button does it, and the search starts empty. The hits of the sources a search does not ask (slash mode) are dropped.
dev: 🔍 `PalettePanelProps` has `via` (`"search"`, `"command"` or `"resume"`: how the entry was chosen) and `openedAt` (when; a new value while the panel is mounted is a new request). The palette stamps each choice of an item with a panel; the host passes both on.
dev: 🔍 A palette source may set `emptyQuery` (it is asked for an empty search, the others are not) and `slashQuery` (while the search starts with `/`, only these sources are asked).
dev: 🔍 A palette source may set `prepare(ctx)`, called each time the palette opens. The app entries use it to read the entries ahead, so the first keystrokes show the app rows at once. The entries stay in react-query's cache for the life of the tab. After a failed read, no keystroke reads them again for a minute; the next opening of the palette does.
user: 🔍 An arrow key pressed before the results are there keeps the first row chosen, so Enter runs it once the rows come.
dev: 🔍 herp-ui Dialog takes `keepMounted`, as in MUI: the closed content stays mounted and hidden.
dev: 🔍 The example app of herp-app (examples/simple_app) has a palette entry with a small panel written as a plain ES module.
dev: 🐛 A new registration replaces the stored endpoints of an app as a whole. Before, the endpoints were merged by position, so a field the new code left out (an icon, a timeout) stayed, and after a removed or moved endpoint one took fields of the endpoint that stood at its place before.
dev: 🔒 The bundle path of an app widget type and of a palette entry may only hold letters, digits, `.`, `_`, `-` and single slashes, with no `.` or `..` segment. An escaped `%2e%2e`, `?` and `#` are refused. The rule is `isValidWidgetEntry` in `herp-types/utils`.
