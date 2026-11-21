---
"api": patch
---

admin: 🔑 An app that asks for no permissions can be installed in one herp and run in another again. Before, the consent written by an install over the endpoint never matched the same package read out of its image, so a reconcile of such an app refused itself with "The image does not hash to the consent the deployed record carries". Only an app whose manifest has no `permissions:` was hit. A record that still carries the old consent has to be updated once through the UI, which writes the consent anew.
dev: 🔑 `readFromImage` carries `permissions` only when the package has some, like the three keys next to it (`publicApi`, `sidecars`, `volumes`). It used to set `permissions: []`, while the SDK leaves the key out for a manifest without permissions, and an empty array hashes differently from no key at all. A spec pins both read paths to the same payload.
