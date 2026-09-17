---
"api": patch
---

dev: 👤 A caller holding the createdFields override keeps the author it names even without read permission on the users entity: the field-level filter no longer strips the createdBy/updatedBy references for the missing read right, so an app writing in the asking user's name is not stamped as the author itself.
