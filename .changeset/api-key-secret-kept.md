---
"api": patch
---

admin: 🩹 On an instance with a secret store keyring (`secrets.keyPath`), editing an api key, for example to turn on "Cloud access", no longer replaces its secret. Before, the edit made a new secret in the background, and the next start of herp stored it over the real one. From then on the key answered 401 for everyone who holds the real secret. A key that broke like this needs a new key. Instances without a keyring were not affected.
admin: 🔐 At start herp never overwrites an api key secret that is already in the secret store. When the record of the key still holds a secret too, herp removes it from the record and writes a warning to the system log (category secret, without the value). When the store cannot read its secret, for example after a lost keyring, the record keeps its secret, so the key keeps working.
dev: 🔐 A `sensitive` serial field is a credential. It is made only when the record is created. A write to a stored record (update, bulk change, kanban move, workflow) never generates it, also when the record misses it. A serial that is not sensitive is still filled in on such a write, as before.
