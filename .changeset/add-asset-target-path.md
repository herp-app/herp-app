---
"api": patch
"web": patch
---

admin: 📎 The workflow node "Add asset" can put files into an asset field inside a document or a dynamic document field: name the path in "Target field", e.g. `specificationValues.produktionsdateien` — the other values of that block stay as they are. A target field that does not exist, is not an asset field, or is named by the field's name instead of the record's key now fails the node with what is there (and the key to write), before any file is stored. Before, such a node reported success while the core dropped the value, and the assets it had stored were attached nowhere.
