---
"api": patch
"web": patch
---
user: 🕒 Several quick saves of a record by the same person now collapse into one version instead of one entry per save; the surviving version keeps the snapshot of the last save and describes the whole edit.
admin: ⚙️ The version squash window is configurable per entity (`versionSquashWindowMinutes`, 0 keeps every save) and has a system default (`app.versions.squashWindowMinutes`, 10 minutes).
