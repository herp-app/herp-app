---
"api": minor
"web": minor
---
user: 📱 "Connect phone" in the user menu pairs the herp phone app: after your password you get a one-time QR code with a countdown, and the menu shows when the phone is connected. The app's home screen shows the workflow cards you may start and opens their tasks, with a scanner for codes.
user: 📋 A task opens in the tab that started its workflow, a display task opens in the task dialog, and the first field of a task gets the focus, so a hand scanner can type right away.
admin: 📱 New workflow nodes for the phone and for scanners: the Mobile trigger (a card on the phone's home screen; its weight orders the cards), Show information, Code scan and the Scan trigger. Ask user opens per device. A role sees a mobile card only with `execute` on that workflow or on its trigger key. The designer builds QR codes for scan triggers.
admin: 🔐 Phones sign in with a one-time pairing token. Their refresh and logout use a header only, and a revoked device is cut off on every path, including media and embedded widgets.
dev: 📱 The Expo phone app is a pnpm island in apps/mobile with its own CI job. The phone WebView loads the mobile entry /mobile.html through a hardened page bridge with a session nonce. Token refresh is single-flight with one retry per 401, sockets re-authenticate and reconnect after a server disconnect, and queued emits keep their arguments.
