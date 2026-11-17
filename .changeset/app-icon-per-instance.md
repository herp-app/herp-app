---
"api": patch
---

admin: 🖼️ The icon of an app no longer gets lost when the configuration moves from one instance to another by git. The icon is now kept per instance, in the `appInstance` file, and no longer in the `app.yml` that travels. At its next start herp moves an icon that still stands in an `app.yml` over by itself.
admin: 🩹 At start herp checks the icon of every app. When the asset is not on this instance, herp takes the avatar of the app user again, or reads the icon from the package of the app. An external app also gets this check when it registers. A reference that points at nothing is removed, with a line in the system log.
admin: 🧹 An install or update no longer creates a second icon asset when the record names an asset of another instance. The new icon is stored over the asset of the app user avatar.
admin: 📋 The review of an install no longer shows release notes. They say what changed from the version before, so they only show in the review of an update. The page of the app still shows the note of the version that runs.
dev: 🔎 Upgrade note: after the first start the `icon:` line is gone from the `app.yml` files, so the working tree of the configuration has changes to commit. On an instance that pulls the configuration, drop local changes under `system/apps` before the pull.
