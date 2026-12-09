# WebDAV Access: development notes

How the app is built and how to work on it. What it does for users is in [Readme.md](Readme.md), the
documentation for admins and users is in [docs/](docs/index.md) (shown on the app's page in herp).

## How it works

```
WebDAV client (Finder / Explorer / davfs2)
        │  Basic auth: user name + app password "<24-hex key id>.<secret>"
        ▼
herp-app-webdav  (own port, 7100)
        │  signature auth per request with the END USER's api key
        ▼
herp API  →  Provider layer  →  content / assets
```

The app adds nothing to the herp API. It uses the generic endpoints (`/api/content/…`,
`/api/assets/…`, `/api/asset-types/…`) and signs every request with the user's key, so herp checks
that user's permissions. The app has no rights of its own. WebDAV traffic goes to the app's own
port and not through the herp proxy. The app registers itself in herp on start (restart, tasks,
settings).

- `src/index.ts` starts the app, reads the settings on ready and on every change.
- `src/settings.ts` turns the settings into the configuration of the resolver and the notifier.
- `src/mounts/mountTree.ts` parses and checks the folder tree. The app and the folder editor share it.
- `src/resolver.ts` walks a path through the tree and lists folders.
- `src/dav.ts` holds the WebDAV routes.
- `src/widgets/` is the folder editor, an input widget of the setting "Folders".
- `config/` ships the bundle `webdav` with the widget type, the widget and the German texts.
- [NOTIFICATIONS.md](NOTIFICATIONS.md) describes the failure messages and their causes.

## Verbs

| Verb | Behaviour |
|---|---|
| `PROPFIND` | Depth 0 and 1 (infinity → 403). One herp round trip per level. |
| `GET`/`HEAD` | A file is streamed from `/api/assets/:id/blob` (Range works). A folder gives a simple HTML listing. |
| `PUT` new name | Upload, new asset, linked into the field (added when `multiple`). |
| `PUT` existing name | Replaces the bytes, the asset gets a new version. |
| `DELETE` | Unlinks the asset from the field and deletes it (the blob goes to GC). |
| `MOVE` | Rename within the folder only. The extension gate of the asset type applies. |
| `COPY`/`MKCOL` | 403. The structure comes from the settings. |
| `PROPPATCH` | 207, every property refused (metadata is edited in herp). |
| `LOCK`/`UNLOCK` | Exclusive write locks in memory (what Finder and Office need to save). |

## Details

- **Listings.** herp hands out at most 500 records per request, so `HerpApi.listContent` loads
  larger limits in pages and keeps a record that moved between two pages once. `TtlCache` shares a
  running load with every caller and starts its window when the load is done. Finder asks for a
  listing once per visible entry, so this keeps a big folder from being loaded many times.
- **Names.** Folder names are normalised to NFC. macOS sends NFD paths on writes (`ä` → `a` + ¨),
  and herp stores NFC.
- **Junk files.** `src/junk.ts` lists the helper files of systems and editors. They are accepted but
  never stored, and reads answer 404.
- **Mime types.** Clients usually send `application/octet-stream` or nothing. `src/mime.ts` then takes
  the type from the extension, because the type drives thumbnails and viewers. A specific type sent
  by the client wins.
- **Concurrency.** Writes to a field link are serialised per record and field (`src/mutex.ts`).
  Several parallel PUTs into a `multiple` folder would otherwise overwrite each other's links. This
  holds within one app instance, the deployment model.
- **Extension gate.** A forbidden extension is refused before the upload streams. The allowed list
  is cached 5 minutes per asset type.
- **Known limit.** Editors that save to a random temp file and rename it over the target are only
  partly supported: the temp file is swallowed, so the rename does not find it.

## Commands

```bash
pnpm --filter herp-app-webdav dev           # tsx watch on :7100
pnpm --filter herp-app-webdav dev:widgets   # rebuilds the folder editor bundle on change
pnpm --filter herp-app-webdav test          # unit + integration (fake herp API) + widget specs (jsdom)
pnpm --filter herp-app-webdav build         # server + widget bundle (build/ui/widgets/widgets.js)
pnpm --filter herp-app-webdav type-check    # server, server specs, widget
```

Quick probe without a file manager:

```bash
curl -i -X OPTIONS http://localhost:7100/dav
curl -i -X PROPFIND -H "Depth: 1" -u "user:<keyId>.<secret>" http://localhost:7100/dav/
curl -T print.pdf -u "user:<keyId>.<secret>" "http://localhost:7100/dav/Production/Order 9001/Position 1/Print files/print.pdf"
```
