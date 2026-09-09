---
"api": patch
"web": patch
---
dev: 🧹 Collaboration rooms opened over REST no longer live forever: REST callers leave the room after their request, a form room with no user for five minutes deletes itself, and a per-socket context room dies with its socket instead of with the whole namespace. Socket handlers test for a document with `hasDocument()` instead of cloning it on every message.
