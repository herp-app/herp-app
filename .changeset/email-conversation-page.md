---
"herp-app-email": patch
---

user: 🎨 The page of a conversation is built like the other record pages. Its assignment is a chip under the subject, the key facts stand in one strip and the mails follow below.
dev: 🎨 The layout `mailThreadLayout` keeps its hid and gets a `headerMeta` page area, a strip for the key facts and a region for the mails. The display `mailThreadDisplay` maps its placements to the new slots, puts labels left and hides empty fields. New field widget `threadAssignmentChip` for the chip under the subject. The chip has a colour only when the field `threadAssignment` gives its items one.
