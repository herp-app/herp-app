---
"api": patch
---

user: 🐛 A record populated through a reference (a product's price calculation, say) shows its current values after it was edited: the reference cache took the record's hid from the event slot that a content write fills with the before/after documents, so an edited record kept its old values there until the api restarted.
