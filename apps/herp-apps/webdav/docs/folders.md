---
title: The folder tree
---

# The folder tree

The folder tree is the setting **Folders** on the app's page in herp (tab **Settings**). It is saved
as the JSON text of a list of folders. The app takes a saved change at once, without a restart.

## The folder editor

- **Tree view.** "Add folder" adds a folder at the top, and "Add below" adds one below the chosen
  folder. Both offer only the kinds of folder that work in that place. Click a folder to edit it on the
  right. The pickers know the entities, the fields of the record above the folder and the asset
  types, so you choose instead of typing names. A folder name per record gets "Insert a field".
  "Sort by" and "Order" sort the records of a folder by one field. A sort by several fields is
  written as JSON.
- **Folding.** The tree starts folded to the top level. Open folders one by one with their arrow, or
  all at once. A closed folder shows a warning sign when a folder below it has a problem.
- **Move, copy, remove.** The chosen folder moves up and down among its neighbours. "Copy" takes it
  with everything below it, and "Paste" or "Paste below" puts the copy wherever its kind works. To
  move a folder to another place, copy it, paste it there and remove the old one.
- **JSON view.** The whole tree as text, to copy or to paste. It also takes a single folder, or the
  old `app` block of a `config.json`. Text that is no JSON, or that holds a malformed folder, is refused
  with the reason. A single folder can be edited as JSON too ("Edit as JSON").
- **Problems.** Folders that are not complete are listed below the editor. A click leads to the
  folder. The app leaves such a folder out, with everything below it, and serves the rest.

## Kinds of folders

A folder is of one kind. Which kind is decided by the key it has.

| Kind | Key | Where it can be | What it shows |
| --- | --- | --- | --- |
| Folder | only `name` / `label` | everywhere except in a files folder | a fixed folder with the folders below it |
| Records of an entity | `entity` | everywhere except in a files folder | a folder per record that matches the filter |
| Referenced records | `reference` | below a record | a folder per record a reference field points to |
| Embedded items | `items` | below a record | a folder per item of a list field (documents or blocks) |
| Files of a field | `asset` | below a record | the files of an asset field |
| Files of dynamic values | `dynamicAssets` | below a record | a folder per file attribute of the record's dynamic values |
| Loop over a list | `list` | not at the top | the folders below it, once per entry of the list |

A folder at the top needs a technical `name`, and a fixed folder at the top needs folders below it or
an entity. The `name` keeps paths working when the visible `label` changes.

### Folder

```json
{ "name": "customers", "label": "Customers", "children": [ … ] }
```

A fixed folder only groups the folders below it. It costs no query. Below a record it starts fresh:
the folders in it no longer see that record, only its tenant.

### Records of an entity

```json
{
    "name": "openOrders",
    "label": "Open orders",
    "entity": "sales__order",
    "filter": { "fields": { "status": { "$eq": "open" } } },
    "recordLabel": "{{context(record:/orderNo)}}",
    "sort": { "orderDate": -1 },
    "listLimit": 500,
    "children": [ … ]
}
```

`entity` is `<bundle>__<entity>`. `filter` has the shape of a list filter in herp. `recordLabel` is the
folder name per record. `sort` decides which records come first: a field key with `1` (ascending) or
`-1` (descending), and several fields in a row, the first one first. Without `sort` the records
changed last come first. The folders in `children` are repeated in each record folder.

Below a record, this kind lists records that point to that record: the orders of a customer, for
example. The filter reads the record above with `{{context(parent:/…)}}`, so no field on the
customer is needed:

```json
{
    "name": "customers",
    "label": "Customers",
    "entity": "crm__customer",
    "recordLabel": "{{context(record:/name)}}",
    "children": [
        {
            "label": "Orders",
            "entity": "sales__order",
            "filter": { "fields": { "customer": { "$eq": "{{context(parent:/_hid)}}" } } },
            "recordLabel": "{{context(record:/orderNo)}}"
        }
    ]
}
```

```
Customers/
  ACME Ltd/            ← the customer (parent)
    Orders/            ← orders where customer is ACME Ltd
      A-1002/  A-1005/
```

`parent` is the record right above. Any of its fields works (`/_hid`, `/customerNo`, …).

### Tenants

Records of the entity `system__tenants` with `"tenantScope": true` make a folder per tenant.
Everything below a tenant folder belongs to that tenant:

```json
{
    "name": "byTenant",
    "label": "Tenants",
    "entity": "system__tenants",
    "recordLabel": "{{context(record:/title)}}",
    "tenantScope": true,
    "children": [ … ]
}
```

The rights of the user count for all tenants alike. A tenant only splits the data.

### Referenced records

```json
{ "reference": "positions", "label": "Position {{index}}", "children": [ … ] }
```

A folder per record the reference field `positions` points to. `{{index}}` is the position in the
list, counted from 1. `{{context(record:/…)}}` reads the referenced record.

### Embedded items

```json
{ "items": "addresses", "label": "{{context(record:/city)}}", "children": [ … ] }
```

A folder per item of a list field with documents or blocks. `{{context(record:/…)}}` reads the item,
`{{index}}` is its position. Without a label the folder is named by its position. The folders below
work on the item, and a written file is stored in the item. Items without an own id are found by
their name or position, so sorting the list in herp can move files to another folder.

### Files of a field

```json
{ "asset": "printFiles", "label": "Print files", "assetType": "AssetType.…", "multiple": true }
```

The files of the asset field `printFiles`. Without a label the folder is named like the field.
`assetType` is the type a new file gets, and a file must have one of its extensions. Without
`assetType` the folder takes no new files. `"multiple": false` is for a field with one file: the
folder then holds one file, which can be replaced. The picker sets `multiple` and `assetType` from
the field.

A files folder holds only files, no folders.

### Files of dynamic values

```json
{
    "dynamicAssets": "specificationValues",
    "schemaSource": { "referenceField": "product", "schemaField": "specificationAttributes" }
}
```

For dynamic values whose attributes are defined on another record, like the specifications of a
variant that its product defines. `schemaSource` names the reference to that record and its schema
field, the same pair as in the configuration of the values field. Every file attribute of the
record becomes a folder, inherited attributes included. A single file attribute holds one file, a
list of files holds many. The asset type comes from the attribute. As long as the reference is empty,
there are no folders.

### Loop over a list

```json
{
    "list": ["A632", "A644", "Q410"],
    "children": [
        {
            "name": "{{context(list:/item)}}",
            "label": "{{context(list:/item)}}",
            "entity": "masterdata__productVariant",
            "filter": { "fields": { "skuCustomer": { "$regex": "^{{context(list:/item)}}" } } },
            "recordLabel": "{{context(record:/skuCustomer)}} - {{context(record:/title)}}"
        }
    ]
}
```

The folders in `children` are made once per entry, and the loop itself makes no folder. In them,
`{{context(list:/item)}}` is a text entry. An entry can also be an object, then
`{{context(list:/code)}}` reads its key `code`. Loops can be nested, and the inner entry wins.

## Folder names

`label` and `recordLabel` are templates. `{{context(record:/path)}}` reads the record of the folder,
`{{index}}` is the position in a list. When two records of one folder get the same name, all of them
get a short id: `ACME [a3f9c2]`. A name that is unique never gets one, so make names unique with a
number or a SKU. Paths with the short id keep working.

## Filters on the signed-in user

`{{context(currentUser:/…)}}` reads the user who is connected. This makes folders per user, like "My
customers":

```json
"filter": { "fields": { "manager": { "$eq": "{{context(currentUser:/_hid)}}" } } }
```

Any field of the user works (`/_hid`, `/email`, …). An expression that stands alone keeps its type,
so `"$in": ["{{context(currentUser:/_hid)}}"]` works too.

## How many records a folder lists

WebDAV has no pages, so a folder lists all its records up to a limit. The nearest `listLimit` counts:
the folder's own, else the one of a folder above, else the setting **Records per folder** (200 when
empty). The app writes a warning to its log when it cuts a listing. herp hands out at most 500
records per request, so a larger limit is loaded in several requests.

When a filter matches more records than the limit, the folder's `sort` decides which ones it lists:
the first ones in that order. With `"sort": { "orderDate": -1 }` a folder limited to 200 shows the
200 newest orders. Without `sort` these are the records changed last. The file manager then orders
the folders it shows by itself, by name or by date.

A big folder takes longer to open. Raise the setting **Listing cache** for it, see
[Settings](settings.md).
