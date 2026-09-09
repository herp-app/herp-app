---
"api": patch
"web": patch
---
dev: ⚡ Typing in a form no longer re-renders every field: the field layer hands each field a stable path, the per-field layout registration runs once per path instead of every render, the error reporter effect has its dependencies, the change tracker copies only object values, and the per-container error badge subscribes to its own fields' error count instead of the whole field record.
