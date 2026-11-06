---
"api": patch
"web": patch
---
admin: 🏷️ an optional enumeration that a save leaves out keeps its value now. before, a delete, a kanban move, a bulk edit or a workflow update erased it.
admin: 🔢 lists keep their `0` and `false` items now.
admin: 🗝️ a null on a required keyValue answers 400 like on every required field, and the record stays editable. a keyValue or dynamic document with an entry named `hasOwnProperty` can be saved again.
admin: 🔒 a secret as items of a keyValue or a list answers 400 instead of storing nothing. errors of a list do not show its values anymore.
admin: 🧩 deleting or moving a layout slot does not give its settings to the next slot.
