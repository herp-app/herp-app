---
"api": patch
"web": patch
---

admin: 🩹 A selection field (enumeration) keeps its value when a record is changed without it. A write that named only some fields — a workflow's update node, an app storing one value, a bulk change — cleared every optional selection field it left out, and one with a default fell back to that default (a status or a direction lost on the way). Only an explicit empty value clears it now, as the form does. Values already lost are not restored: check selection fields that workflows or apps update.
