---
"herp-app-mcp": minor
---

admin: ⚠️ The endpoint POST /mcp/admin is removed and now answers 404. It had no tools. The tools for administrators are in the new app mcp-admin on its own port.
admin: The setting `app.adminTools` in the app configuration is no longer read. An operator who set it can remove it; leaving it does no harm.
dev: `buildAdminServer` and the type `IMcpAppConfiguration` are removed. The app is a plain `HerpApp` without settings of its own.
