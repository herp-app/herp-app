---
"herp-connect": minor
---

dev: ✨ Every REST call (`get`, `getBinary`, `post`, `put`, `delete`, and the content calls that take options such as `getRaw`, `listRaw`, `createRaw`, `updateRaw`, `deleteRaw`, and now `getLabel` and `revealSecret` as well) takes an optional `signal` (an `AbortSignal`) in its options. When it fires, the HTTP request is closed and the call rejects with axios' cancel error. A signal that has already fired sends no request. What the server did with a request it already received is not undone.
