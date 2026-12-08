---
"web": minor
"herp-types": minor
"herp-app": minor
---
user: 🧹 A card in a form or a record page is left out when none of its places holds anything, for example the card of a feature that is switched off. A card whose fields are only hidden by a condition stays, and so does a card that shows "+N empty".
user: 🧹 A group in the left menu without an entry to show is left out.
dev: 🔌 herp-app checks the key `feature` of an app migration when the app starts: a Feature hid that names a feature yml of the package, in the bundle of the migration. An operation that carries `feature` or writes a feature stops the start too. The check is `migrationFeatureProblems` in `herp-types/app`.
dev: 📖 The herp-app Readme explains features for app authors: the feature yml, the key `feature` on documents, docks and translations, how an install, an update and the app page choose features, and `feature` on app migrations.
