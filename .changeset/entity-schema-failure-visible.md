---
"api": patch
"web": patch
---
admin: 🧱 An entity whose content schema cannot be built at boot is reported as a system log message naming the entity and the cause (it used to be a console line only, surfacing later as "Schema … does not exist"). A search reindex or repair skips such an entity instead of aborting the whole run.
