---
"api": minor
"web": minor
"herp-types": minor
---

admin: 🛍️ New page Apps → Marketplace. It shows the apps herp offers, with icon, title and description in your language, and marks the ones that are installed. "Install" adds the app and opens the install wizard right away. Apps that are not on the marketplace are added with the dashed card "Add app manually" at the end, with their image path as before. "Add app" on the apps page now opens the marketplace, and above the apps list herp recommends the apps that are not installed yet. The tip "What are apps?" on the admin dashboard links to the marketplace. Installing needs a container runtime: without one the marketplace shows the apps without install and says why, and the recommendations and the tip's link are left out.
dev: 🛍️ New route `GET /api/apps/marketplace` (read permission of apps), with `canInstall` true when `containerRuntime.provider` is not `none`. The core reads the catalog from https://herp.app/marketplace/apps.json, a fixed address, keeps it for 15 minutes and uses the last good copy when herp.app does not answer. A catalog entry matches an app record by the app's name, or else by its image repository. herp-types has `IMarketplaceApp`, `IMarketplaceEntry`, `IMarketplaceList`, `readMarketplaceCatalog` and `localizedText`.
