---
"api": patch
"web": patch
---
admin: 🔍 Search indexes are created at boot for every search-enabled entity (and again after an entity configuration changes). An entity that was just made search-enabled no longer breaks the federated content search for every other type until someone reindexes — a type without an index is simply left out of the query until its first reindex fills it.
