---
"api": patch
"web": patch
---
admin: 📎 An asset field must name its asset type. Creating one without it, or installing an app that ships one, is refused with the setting named, also for an asset entry in a record's attribute schema (that message used to read "undefined for field …"). Before, such a field loaded and, as the item of a multiple field, left its entity without a content schema: every read of it failed with "Schema … does not exist". An asset field in a yml without `assetType` is now left out at startup and named in the system log — give it its asset type.
admin: 🧾 Configuration problems reach the system log with their cause, not only the console: a field that does not validate is left out under its name, and so is a multiple or document field built from it — the API still starts, where before it stopped with "the loading order is wrong". A content schema that does not build after a configuration reload (an app installation, a reload from the admin) is logged as it already was at startup; an entity that had a schema keeps it, and the log says so.
