---
"herp-widget": minor
"web": patch
---

dev: ✨ Widget API 1.7.0: widget channels. `useContextChannel(namespace)` reads the entries of a namespaced key in the data context, `useSetContextChannel(namespace)` sets one entry or removes it with `null`. Widgets, also of different apps, share a passing state this way, for example "a price provider is computing". Inside a form the channel belongs to that form. It is never saved and never synced.
dev: A widget that must also run on an older host imports the namespace (`import * as herpWidget from "herp-widget"`) and checks `typeof herpWidget.useContextChannel === "function"`.
user: 🩹 A select or a menu inside a modal opens and takes a click again. Before, the modal pulled the focus back and closed it at once.
dev: 🔍 A test aid: with `herp.debugWidgets` set to "1" in the browser's local storage, every field placement of a layout gets a coloured frame naming the field and the widget it renders.
