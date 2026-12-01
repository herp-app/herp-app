---
"web": patch
---
user: 🧩 The layout elements text, badge and message show nothing for a pill that has no value yet, like the prefix and suffix of a field. Before they showed the "Could not resolve" placeholder, and the raw template for an `error:` pill.
user: 🐛 A pill that follows a record the user may not read, or that no longer exists, shows its default value. Before a prefix or suffix with such a pill stayed empty forever.
dev: 🧩 `useResolvedText(text)` resolves one text with pills and gives `{ text, loading }`. `useFieldAffixes` and the layout elements text, badge and message use it. The resolver names the context keys no scope publishes yet (`unpublishedKeys`) and the records it could not load (`failedReferences`, from `useReferenceLoader`). A text stops waiting for a failed record, a request still waits.
