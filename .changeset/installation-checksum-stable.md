---
"api": patch
---

admin: 🔐 An app's consent digest no longer depends on the order the package's keys arrive in, so an app installed from its own endpoint and deployed as a managed container verifies against its image instead of being refused with "does not hash to the recorded consent". A consent recorded under the previous digest no longer verifies: install or update the app once through the UI, which records the current one.
