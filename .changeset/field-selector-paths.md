---
"api": minor
"web": minor
---

admin: 🧭 The widget "Field selector (multiple)" has a new option "Allow typed paths" (`paths`). With it an admin can type a path into a field, for example `customer._label`, and enter it with Enter. It shows as a chip next to the picked fields. The option is off by default, so every existing widget works as before.
admin: 🛡️ A typed path is only taken when it starts with a field of the chosen entity and holds only letters, digits, `_` and `-` between the dots. The record keys `_label` and `_hid` are taken too, as a whole path. A path with a reserved name like `__proto__` or `constructor` is not taken. An entry that is not taken adds nothing.
dev: 🧩 `selectedKeysOf` in `fieldSelectorPath.ts` turns the picked options and typed values of the list into keys. The single "Field selector" is unchanged and still offers top-level fields only.
