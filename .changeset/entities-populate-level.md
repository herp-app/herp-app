---
"api": patch
---
dev: 🐛 `GET /api/entities` reads `populateLevel` again. Before, the level got lost on the way to the resolver, and the list followed every reference of every entity. Without a level the list now populates one level, and level 0 populates nothing.
