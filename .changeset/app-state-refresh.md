---
"api": patch
"web": patch
---

admin: 🔄 The app page shows the new state of an app right after an install, update, uninstall, redeploy, start or stop, also when someone else did it. In the apps list and on the dashboard only the health dot and the update badge refresh, the list rows themselves still need a reload. Before, the health still showed the old version until the page was reloaded. After such a change the app page checks the health every few seconds for up to a minute, until the app is online, but only when the app is installed and its container runs.
admin: 🧩 The install dialog keeps its success screen with the connection credentials until you close it. A second install of the same app in one session (after an uninstall) no longer fails with "The installation was not checked before".
dev: 📣 New event `app:state` (source `["app", <hid>]`, payload `{ content: <hid> }`). The api sends it at the end of install, update swap, uninstall, redeploy, start, stop and restart, the boot reconcile and the hourly update sweep (only for an app whose pulled image changed the pending update), never from `persistApp`. A step that fails after it already changed the container sends it too. The web refreshes the app's queries on it in `useLiveQueryRefresh` through `refreshAppQueries` (`sections/admin/apps/appQueries.ts`, which also holds the shared app query keys). `AppHealthIndicator` takes `pollUntil` for a short poll and keeps a health answer for 30 s. The app page gets `pollUntil` from `useAppHealthPoll`.
