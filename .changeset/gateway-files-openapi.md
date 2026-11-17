---
"herp-app-gateway": patch
---

admin: 📖 The API Docs now list the file routes of herp in a section herp files: the upload `POST /api/assets` and the download `GET /api/assets/{hid}/blob`. They point at the root of the same host, not at the api prefix.
admin: 📖 An asset field now shows in the API Docs as the `_hid` of an uploaded file. Before it showed without a type.
admin: 📖 The documentation says to send `assetType` and `meta` before `file`, where the hid of the asset type comes from, and shows the upload with curl.
