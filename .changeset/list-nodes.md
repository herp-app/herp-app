---
"api": minor
"web": minor
---

admin: 📋 Three new workflow nodes under "Data → Lists": "New list" builds a list from values and pills, "Add to list" adds items at the end, the start or an index — or replaces the item at an index — and "Remove from list" removes items by value (every occurrence) or the item at an index. With "Without duplicates" Add to list merges two lists: items already in the list and repeats among the new ones are skipped, and a hid counts as the same item as the record it names. Empty items (e.g. a pill that found nothing) are left out unless switched off; each node hands on the new list and its count, and an Update node takes the whole list from one pill. The node picker shows such groups as collapsible headings inside their group.
dev: 🧩 Node types can name a palette `subGroup` (INodeTypeMeta / INodeTypeDescriptor).
