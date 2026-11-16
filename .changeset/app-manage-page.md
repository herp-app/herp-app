---
"api": minor
"web": minor
"herp-types": minor
---

admin: 🧭 New page for one app. On the left are the general facts with the health, the lifecycle and, for an installed app, the tasks. On the right are tabs. "Info" shows the description of the app. "Configuration" holds the app settings and is only there for an installed app with settings and a viewer with the right "App: settings". Only the open tab is mounted on this page. After an install the page opens "Configuration" when the app has it.
admin: 🏷️ A tab of a layout can have an icon. It shows in front of the label. The layout schema has an icon field with the icon picker for it, the settings of a tab in the layout designer do not offer it yet.
user: 🗂️ Tabs of a layout now open the tab that "Default tab" names, before they always opened the first one. All tabs stay mounted like before, so the error count of a fieldset around the tabs also counts fields in a tab that was not opened yet. The tab bar scrolls when the tabs do not fit.
user: 📐 A column of a grid region no longer grows past its share when its content is wide (a long line or a code block).
dev: 🧩 `LayoutTabsRaw` takes `tabs: [{ id, label, icon?, children }]` and `defaultTab` instead of `tabButtons` and `tabPanels`, and `onlyActivePanel` to mount only the open panel. `ILayoutTabsData` tabs have `icon?`, and a tabs element made in code can set `onlyActivePanel` (the layout schema has no field for it). A layout container now passes the paths of its fields on to the container around it also when the fields mount together with it. `gridTemplateColumnsOf` in `components/layout/LayoutUtils` builds the grid columns.
