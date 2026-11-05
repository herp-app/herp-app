---
"api": patch
"web": patch
---
admin: 🔗 a record that is referenced on several places is now expanded on every place, not only on the first one. fixes the header button of a view showing "This menu link does not have a valid component linked".
admin: 🛡️ populate only follows reference and asset fields and checks the read rights of every populated record, also in lists, keyValues, backwards fields and assets.
admin: 🔒 fields marked as `sensitive` are removed also below keyValues and lists. filters on them answer 400 and sorts on them are ignored.
admin: 📏 `populateLevel` is limited to 5 and `populate` to 32 paths. expanding the same record again is limited per read.
admin: 🗝️ keyValue fields with number like keys, with keys like `toString` and keyValues in lists or in keyValues can be saved now.
