# herp-app-webdav

Serves herp content as a **mountable WebDAV filesystem**. Folder trees are
declared in the **service configuration** (`configuration/config.json`),
folders map to records/reference fields, files are **Assets** linked in
asset fields. The herp API is **not extended** for this service — it talks
to the existing generic endpoints (`/api/content/…`, `/api/assets/…`,
`/api/asset-types/…`) and signs every request with the **end user's** API
key, so the Provider layer enforces that user's permissions on every
operation.

```
WebDAV client (Finder / Explorer / davfs2)
        │  Basic auth: username + app password
        ▼
herp-app-webdav  (this service, own endpoint, e.g. :7100)
        │  Signature auth per request (END USER's api key)
        ▼
herp API  →  Provider layer  →  content / assets
```

## Authentication — app password

WebDAV clients only know username + password. The password carries the herp
API key pair:

```
password = "<apiKeyId>.<secret>"
            └── 24-hex id of the userApiKeys record + its secret
```

Create a key in herp under **API Keys** (menu), then combine
`<record id>.<secret>`. The username is informational (shown by the OS,
not evaluated). The service holds **no own privileges** — a request can do
exactly what the key's user may do.

> TLS: terminate HTTPS in front of this service (ingress). Windows refuses
> Basic auth over plain HTTP by default.

## Mount configuration

`configuration/config.json` → `app.app.mounts`. `app` is the root the SDK reads; the inner
`app` block is this app's own configuration:

```jsonc
{
    "app": {
        "connection": { "host": "http://localhost", "port": 5050, "routePrefix": "/api" },
        "server": { "port": 6100, "publicPort": 7100, "host": "localhost" },
        "app": {
            "id": "webdav",
            "listLimit": 200,
            "mounts": [
                {
                    "name": "production",
                    "label": "Production",
                    "entity": "his__order",
                    "filter": { "fields": { "status": { "$eq": "open" } } },
                    "recordLabel": "Order {{context(record:/orderNo)}}",
                    "children": [
                        {
                            "reference": "positions",
                            "label": "Position {{index}}",
                            "children": [
                                {
                                    "asset": "printFiles",
                                    "label": "Druckdateien",
                                    "assetType": "AssetType.6b0000000000000000000121",
                                    "multiple": true
                                }
                            ]
                        }
                    ]
                }
            ]
        }
    }
}
```

Node kinds (discriminated by which key is set):

- **entity list** — `entity` (`"<bundle>__<entity>"` or `{ bundle, entity }`)
  plus optional `filter` (mingo, same shape as the content endpoints),
  `recordLabel` and `listLimit`: one folder per matching record. Works at
  the mount root, inside static folders, AND directly below a record (see
  reverse listing).
- **static folder** — only `name`/`label` + `children`: pure structure, no
  db query. Static folders nest static folders and entity lists freely.
- **tenant root** — an entity list over `system__tenants` with
  `tenantScope: true`: the first folder level is one folder per tenant, and
  descending a tenant scopes EVERYTHING below it to that tenant (sent as the
  `X-Tenant` header on every content/asset call). Access stays governed by
  the user's (global) permissions — tenant is only a data partition, so a
  restricted role simply shows less. The tenant registry itself is queried
  cross-tenant. Example:

  ```json
  {
      "name": "byTenant",
      "label": "Mandanten",
      "entity": "system__tenants",
      "recordLabel": "{{context(record:/name)}}",
      "tenantScope": true,
      "children": [ /* the normal per-tenant tree */ ]
  }
  ```

  ```
  /dav/Mandanten/
    /ACME GmbH/        ← X-Tenant = this tenant for everything below
      /Kunden/ …
    /Globex AG/ …
  ```
- **reference level** — `reference: <field>` below a record: sub-folder per
  referenced record (follows a forward reference FIELD).
- **reverse listing** — an **entity list below a record**: a fresh query
  scoped to the enclosing record via `{{context(parent:/path)}}` in its
  `filter`. This is the folder-tree twin of a dashboard's context-scoped
  sub-view (e.g. a customer dashboard showing that customer's orders) — no
  DB backwards-reference field needed, just a filter. `parent` is the
  immediate enclosing record; any of its fields work
  (`{{context(parent:/_hid)}}`, `{{context(parent:/customerNo)}}`, …).
- **embedded-items level** — `items: <field>` below a record, for
  `FieldMultiple(items: document|block)`: sub-folder per embedded element.
  `label` resolves per element (`{{context(record:/path)}}` reads the
  element, `{{index}}` its 1-based position; default the position). The
  element's own asset/reference/items fields descend via `children`;
  writes rewrite the host record's array field. Elements without an own
  `_hid`/`id` are addressed by name/position — renaming host array order
  can shift folders.
- **asset level** — `asset: <field>` below a record: folder of files.
  Declares `assetType` (hid, enforced on upload) and `multiple`
  (`false` = single FieldAsset, the folder holds at most one file).
- **dynamic asset level** — `dynamicAssets: <valuesField>` below a record,
  for a `dynamicDocumentValues` field (runtime attributes defined on a
  referenced record, e.g. an order position's specifications defined by its
  product). `schemaSource: { referenceField, schemaField }` names the
  sibling reference and the schema field on the referenced record — the
  same pair the values field's own configuration carries. Every ASSET entry
  of the record's EFFECTIVE schema (inheritance composed by the API, e.g.
  product ← product type) becomes a folder: `fieldType: asset` holds one
  file, a `multiple` of asset items holds many. The upload AssetType gate
  comes from the entry definition — no per-folder config. No reference set
  yet ⇒ no folders. Writes rewrite the values map (sibling values kept).

  ```jsonc
  {
    "dynamicAssets": "specificationValues",
    "schemaSource": { "referenceField": "product", "schemaField": "productAttributes" }
  }
  ```

Static folders and entity lists live at the mount root / inside static
folders; reference and asset levels live below records. A mount with
`entity` set directly (flat form) lists its records at the mount root.

- `recordLabel` / `label` — folder-name templates. `{{context(record:/path)}}`
  reads the record, `{{index}}` is the 1-based position in a reference list.
  Folder names are the plain resolved labels; ONLY when two records of one
  listing produce the same name do ALL colliding folders get a short-id
  suffix (`ACME [a3f9c2]`) — order-independent, so a plain name never
  silently switches records. Make labels unique (SKU, number …) and no
  suffix ever shows. Old suffixed paths keep resolving.
- `listLimit` — cap of one listing (WebDAV has no paging). The NEAREST
  value wins: entity node → enclosing static folders/mount → global
  `service.listLimit` (default 200). A truncated listing logs a warning.
- `listCacheTtlMs` (ms, default 1500) — burst cache for entity-list
  queries. Browsing one folder makes macOS fan out into many identical
  listing queries within milliseconds (it probes each entry — a customer
  "…e.V" is taken for a package, so Finder asks for "…/Contents"). This
  coalesces the burst into a SINGLE query (concurrent callers share the
  in-flight promise) and reuses the result for the window. Keyed per api
  key (results are permission-filtered) and per resolved filter (a reverse
  listing keys on its parent's hid). Set `0` to disable (fully live, more
  queries); higher = fewer queries but staler listings. Independent of the
  client's own (much longer) directory cache, so it doesn't worsen how
  quickly changes appear.
- `traceRequests` (bool, default off) — log every request
  (method/path/status/ms/headers) to `logs/webdav-<date>.log`. DAV clients
  swallow response bodies (Finder only shows "-8058"); turn this on to see
  the real client sequence and why a step failed.
- `notifications` — push failure reasons back to herp, since DAV clients
  hide them. Two channels per real failure: a plain message in the user's
  **bell** (via `POST /api/notifications/user`, delivered to the user's
  personal role) and, for warning+/error cases, a technical line in herp's
  **system log** (admin UI). Config:
  `{ enabled (default true), throttleMs (60000), maxPerMinute (10),
  minSeverity ("info"), log (true) }`. Failures are classified to a stable
  `causeCode` (`src/notifyCases.ts`); noise (404s, package probes) never
  notifies. Throttled per `(user, code, path)` + a per-minute ceiling — a
  retrying client can't flood the bell. See NOTIFICATIONS.md for the full
  catalogue and message texts.

Folder names are Unicode-normalised to NFC. macOS sends decomposed (NFD)
paths for write targets (`ä` → `a` + combining ¨) while the DB stores NFC;
without normalisation every umlaut folder would 404 on write.
- **`currentUser` in filters** — filter values may reference the calling
  user via `{{context(currentUser:/path)}}`; resolved per request against
  `GET /api/users/info` (cached 60s per api key). Per-user mounts:

  ```json
  "filter": { "fields": { "createdBy": { "$eq": "{{context(currentUser:/_hid)}}" } } }
  ```

  Any user field works as a path (`/_hid`, `/email`, …). A single
  expression keeps its raw type, so `$in` accepts
  `["{{context(currentUser:/_hid)}}"]` as well.
- **`parent` in filters (reverse listing)** — an entity list placed below a
  record can scope its query to that enclosing record via
  `{{context(parent:/path)}}`. A customer folder listing the orders that
  reference it — no DB backwards-reference field, just a filter, exactly
  like a dashboard sub-view that reads the host record's id from context:

  ```json
  {
      "name": "customers",
      "label": "Kunden",
      "entity": "crm__customer",
      "recordLabel": "{{context(record:/name)}}",
      "children": [
          {
              "entity": "sales__order",
              "label": "Bestellungen",
              "filter": { "fields": { "customer": { "$eq": "{{context(parent:/_hid)}}" } } },
              "recordLabel": "{{context(record:/orderNo)}}"
          }
      ]
  }
  ```

  resolves to:

  ```
  /dav/Kunden/
    /ACME/                    ← customer record  (parent)
      /Bestellungen/          ← reverse listing: orders where customer == ACME._hid
        /A-1002/  /A-1005/    ← order records (may nest their own children)
  ```

  `parent` is the immediate enclosing record only; `recordLabel` still uses
  `record` for the record being listed. `parent` needs no extra fetch (the
  record is already in hand), so it costs nothing beyond the list query.
- **loop nodes** — a node with `list` expands its `children` once per item
  at startup and creates no folder itself. `{{context(list:/item)}}` is the
  current string item; object items expose their properties
  (`{{context(list:/code)}}`). Runtime expressions (`record:`,
  `currentUser:`) pass through untouched; loops nest (inner values shadow
  outer ones). One folder per customer article family:

  ```json
  {
      "name": "daimler",
      "label": "Daimler",
      "children": [
          {
              "list": ["A632", "A644", "A001", "Q410", "A372"],
              "children": [
                  {
                      "name": "{{context(list:/item)}}",
                      "label": "{{context(list:/item)}}",
                      "entity": "masterdata__products",
                      "filter": { "fields": { "skuCustomer": { "$regex": "{{context(list:/item)}}" } } },
                      "recordLabel": "{{context(record:/skuCustomer)}} - {{context(record:/title)}}",
                      "children": [ { "asset": "printFiles", "label": "Druckdateien", "assetType": "AssetType.…", "multiple": true } ]
                  }
              ]
          }
      ]
  }
  ```

A nested tree like the products example above resolves to:

```
/dav/Produkte/                            ← mount (static folder)
  /Banner/                                ← entity list (filtered)
    /P-100 - Banner XL [a3f9c2]/          ← product record
      /Druckdateien/  /Vorschaubild/      ← asset field folders
  /Daimler/                               ← static folder
    /A632/                                ← entity list (filtered)
      /A632-77 - Türschild [b7d001]/ …
```

## Verb semantics

| Verb | Behaviour |
|---|---|
| `PROPFIND` | Depth 0/1 (infinity → 403). One herp round-trip per level. |
| `GET`/`HEAD` | File: streamed from `/api/assets/:id/blob` (Range supported). Folder: simple HTML listing. |
| `PUT` new name | Upload → new Asset → linked into the field (append when `multiple`). |
| `PUT` existing name | Byte replace → new Version (Versions module). |
| `DELETE` | Unlink from the field + delete the Asset (blob goes to GC). |
| `MOVE` | Rename within the folder only; extension gate of the AssetType applies. |
| `COPY`/`MKCOL` | 403 — structure is config-derived. |
| `PROPPATCH` | 207, all properties refused (metadata is edited in the web UI). |
| `LOCK`/`UNLOCK` | Exclusive write locks, in-memory (what Finder/Office need to save). |

OS noise and editor temp/lock companions (`.DS_Store`, `._*`, `Thumbs.db`,
`desktop.ini`, `~$*`, `.~lock…#`, `.crdownload`/`.part`/`.download`,
`.sb-*`, emacs/vim locks + swaps, trailing-`~` backups — see `src/junk.ts`)
are accepted but never persisted; reads answer 404. Only unambiguous
temp/lock names are swallowed — a file a user genuinely stored is never
hidden.

WebDAV clients usually PUT with `application/octet-stream` (or no
Content-Type at all) — the service derives the real mimeType from the file
extension in that case (`src/mime.ts`), because the stored type drives
thumbnail generation (`image/*`, `application/pdf`) and the viewers. A
specific client-sent type always wins.

**Concurrency.** Field-link writes are serialised per (record, field) via
an in-process mutex (`src/mutex.ts`): dropping several files into a
`multiple` folder at once fires parallel PUTs that each read-modify-write
the same array — without serialisation the last write clobbers the others'
links (lost update). Guards races within one service instance (the
deployment model); several instances writing the same field would need
optimistic concurrency on the API.

**Extension gate.** A forbidden extension is rejected *before* the upload
streams, with a readable reason listing the allowed extensions (allowed
list cached 5 min per AssetType). DAV clients surface only an opaque OS
error, so the real reason lives in the service log (`traceRequests`).

**Known limitation — in-place editing.** Editors that save via
"write a random temp file, then rename it over the target" are only
partially supported: the temp companion is swallowed but the following
rename can't find it. Direct-PUT saving (the common WebDAV path, e.g.
TextEdit, most image tools) works. Prefer download → edit → re-upload for
Office-style safe-save workflows.

## Connecting

- **macOS Finder**: ⌘K → `https://<host>/dav/` (or `http://localhost:7100/dav/` in dev)
- **Windows Explorer**: Map network drive → `https://<host>/dav/`
  (HTTPS required; default 50 MB file-size cap — `FileSizeLimitInBytes`)
- **Linux**: `sudo mount -t davfs https://<host>/dav/ /mnt/herp` or
  `davs://<host>/dav/` in GNOME/KDE

## Development

```bash
pnpm --filter herp-app-webdav dev    # tsx watch on :7100
pnpm --filter herp-app-webdav test   # unit + integration (mocked herp API)
pnpm --filter herp-app-webdav build
```

Quick probe without an OS client:

```bash
curl -i -X OPTIONS http://localhost:7100/dav
curl -i -X PROPFIND -H "Depth: 1" -u "user:<keyId>.<secret>" http://localhost:7100/dav/
curl -T print.pdf -u "user:<keyId>.<secret>" "http://localhost:7100/dav/Production/Order 9001 [a3f9c2]/Position 1 [b7d001]/Druckdateien/print.pdf"
```

The service registers itself as an app on startup (restart/task
plumbing); WebDAV traffic is served on the service's own endpoint and does
not go through the herp ingress proxy.
