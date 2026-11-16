---
"api": minor
---

dev: 🔑 An install now marks the app installed before it hands over the credentials and before it starts the container of the app. Together with it the record gets the installed version, the grant to act as the user, the public api prefix and the settings schema. So an app can read its own settings at its first boot and no longer gets a 401 there. This works for an app the core runs and for an app the core does not run.
dev: 💾 This mark stays in memory until the install has finished. Only the final record writes it to disk. So when herp stops during an install, it starts again with the record as it was before, and the install can simply run again.
dev: ↩️ When the credentials or the container step fail after that, herp sets these fields back to what they were before. So a failed install is never marked installed and can be tried again. A reconcile of a record that already said installed keeps saying it. A required sidecar that fails after the app container started also sets them back.
dev: 🧹 A failed first install also removes the app container and revokes the api key of this attempt. So no app keeps running with valid credentials while its record says not installed. The app user stays, and the next install takes it over.
dev: 🔒 Two writes of the same app record now run one after the other, in the order they started. So an older write, for example of a registration, can no longer land on disk after a newer one.
dev: ✍️ Because the record says installed while the app boots, its first registration must be signed with its own api key, like every later one. The SDK does this with the key the install wrote into its config. An app that registers without a signature at its first boot is refused.
