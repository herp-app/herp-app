---
"api": patch
"web": patch
---
admin: 🖼️ The preview of an asset whose file is missing from the blob store answers 404 like the blob route does, instead of failing with a server error and a "Blob not found" log entry on every render of the gallery.
