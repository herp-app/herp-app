# WebDAV → herp user notifications (spec)

## Why

WebDAV clients swallow the HTTP response body. Finder shows only a generic
"-8058" or "you don't have the required access rights"; Windows Explorer is
just as opaque. The real reason — a missing permission, a mount
misconfiguration, a field constraint — never reaches the user, so every
failure looks like "it's broken".

This service already knows the exact reason (it surfaces the herp API error
and logs it to file). The idea: push that reason back through herp itself,
where the client can't hide it, on **two channels**:

- **User notification** — a plain, actionable message ("This folder keeps a
  single file — replace it instead of adding a second"), delivered to the
  user in the herp bell.
- **Admin/technical log** — the exact field/entity/config key and the fix,
  written into herp's **system log** (visible in the admin log UI), *not* a
  second notification. Admins already watch the log; that's where "why did
  this fail for user X" belongs.

## Delivery — two channels

### 1. User notification → new service endpoint (DECIDED)

Notifications in herp are strictly **role-scoped** (`recipientRole`,
delivered to every user holding the role). To reach a single user cleanly we
add a small, generically useful endpoint — a service sends just the user and
the text, no role plumbing:

```
POST /api/notifications/user
{
  "user": "Content__system__user.<id>",   // recipient
  "message": "‘Positionsbild’ keeps one file — drop a file with the same name to replace it.",
  "severity": "info",                       // error | warning | info
  "title": "Couldn’t add the file",
  "source": { "menu": "...", "contentId": "..." }   // optional deep-link
}
```

- The **API** resolves the recipient's personal role server-side (the role
  named like the user — a lookup that is local and cheap inside the API) and
  creates the normal role-scoped notification record. The notification data
  model is unchanged; only the entry point is new.
- **Auth:** the calling service signs as the acting user (as today). Sending
  to *oneself* needs no extra grant; sending to *another* user requires a
  `notification:create` permission — reuse the existing check. For WebDAV the
  recipient is always the acting user, so no new grant is needed.
- This replaces the earlier "resolve the personal role inside the service"
  idea — resolution now lives in the API, the service stays dumb.

### 2. Admin/technical detail → herp system log

The technical cause goes to `POST /api/system-log-messages` (already exists),
so it shows up in herp's admin log UI:

```
POST /api/system-log-messages
{
  "message": "WebDAV: field ‘customerFiles’ on ordermanagement__order is FieldMultiple but mount declares multiple:false",
  "variant": "error",          // error | warning | info | log
  "source": "server",
  "category": "webdav",
  "details": "<mount path>, user <hid>, DAV PUT, api 400 …",
  "timestamp": "<iso>"
}
```

No separate admin notification. One user-facing notification (channel 1) +
one log line (channel 2) per real failure.

### Cross-cutting rules

- **Throttling (critical):** clients retry a failed op many times — Finder
  fired the same `DELETE`/`PROPFIND` back-to-back for seconds. Dedup by
  `(userHid, verb, path, causeCode)` within a window (default 60 s) → one
  notification + one log line, not per retry.
- **Rate ceiling:** a hard cap per user/minute on top of dedup, so a
  misbehaving client can never flood the bell.
- **Scope:** only *actionable, surprising* failures use channel 1. OS/client
  noise never notifies and never logs at warn+ (see "Never notify"). Pure
  config errors may log (channel 2) even when there's no sensible user text.
- **Severity** maps to notification severity and log variant.
- Each `causeCode` below is stable → keys throttling, translation, and
  per-code enable/disable.

### Suggested service config

```jsonc
"notifications": {
    "enabled": true,
    "throttleMs": 60000,
    "maxPerMinute": 10,
    "minSeverity": "warning",   // info-level events (verb limits) can be muted
    "log": true                 // channel 2 on/off
}
```

---

## Cases that SHOULD notify

Severity legend: 🔴 error · 🟠 warning · 🔵 info. Each case lists the
**user notification** (channel 1) and the **herp log** line (channel 2).

### A — Permissions

| code | trigger | cause | dav | sev |
|---|---|---|---|---|
| `perm.read` | open a folder/file | user lacks read on the entity/asset | 403/empty | 🟠 |
| `perm.write` | save / drop a file | user lacks `Asset:create`/`:update` or content update | 403 | 🔴 |
| `perm.delete` | delete a file | user lacks `Asset:delete` / content update | 403 | 🔴 |

- **`perm.write` — user:** "You can't save into ‘{folder}’ — your account
  doesn't have write permission for these files. Ask an admin to grant it."
- **`perm.write` — log:** "WebDAV write denied for {user} on
  `{bundle}__{entity}`/`{field}` (asset `{assetType}`) — missing
  content/asset update permission."
- **`perm.read` — user:** "Some items in ‘{folder}’ aren't visible to you —
  you're missing read permission. They're hidden, not gone."
- **`perm.delete` — user:** "You can't delete ‘{file}’ — no delete permission
  for these files."

> A read-denied item is *silently hidden* today (the resolver swallows 403
> per item). Only notify when the whole target is unreadable, or the user
> tried an explicit action — never per hidden item.

### B — Mount / data-model misconfiguration

| code | trigger | cause | dav | sev |
|---|---|---|---|---|
| `cfg.entityMissing` | open a mount folder | `entity`/bundle doesn't exist | 502 | 🔴 |
| `cfg.entityMalformed` | open a mount folder | `entity` not `<bundle>__<entity>` | 502 | 🔴 |
| `cfg.fieldNotArray` | save into a folder | field is `FieldMultiple` but mount says `multiple: false` | 403 | 🔴 |
| `cfg.fieldRequiredEmpty` | save/edit a record | a required single-asset field is absent → strict validation fails | 403 | 🔴 |
| `cfg.minItems` | delete the last file | field enforces ≥1 item (`optional: false`) | 403 | 🟠 |
| `cfg.assetTypeMissing` | drop a file | asset folder has no `assetType` in config | 403 | 🔴 |

- **`cfg.entityMissing` — user:** "‘{folder}’ can't be opened right now — it's
  misconfigured. An admin has been notified in the log."
- **`cfg.entityMissing` — log:** "WebDAV mount ‘{mount}’→‘{folder}’ points at
  entity `{entity}`, which doesn't exist. Fix the `entity` in the mount
  config (e.g. `sales__order` → `ordermanagement__order`)."
- **`cfg.fieldNotArray` — user:** "Couldn't save ‘{file}’ to ‘{folder}’ — this
  folder is misconfigured."
- **`cfg.fieldNotArray` — log:** "Field `{field}` on `{bundle}__{entity}` is a
  `FieldMultiple` (array) but the mount declares `multiple:false`. Set
  `multiple:true` for this asset folder."
- **`cfg.fieldRequiredEmpty` — user:** "Couldn't update this record — a
  required field is empty. The setup needs an admin adjustment."
- **`cfg.fieldRequiredEmpty` — log:** "Update of `{bundle}__{entity}`
  #{record} rejected: required field `{field}` (single asset) is empty and
  fails strict validation. Make `{field}` optional or fill it (cf. the
  `previewImage` migration)."
- **`cfg.minItems` — user:** "‘{folder}’ must keep at least one file. You can
  **replace** a file (drop one with the same name), but you can't remove the
  last one here."
- **`cfg.minItems` — log:** "Delete rejected: `{field}` on
  `{bundle}__{entity}` requires ≥1 item (`optional:false`). Make it optional
  to allow emptying — Finder's copy-replace deletes first, so overwrite fails
  too."
- **`cfg.assetTypeMissing` — log:** "Asset folder ‘{folder}’ has no
  `assetType` in the mount config — uploads disabled. Add the AssetType hid."

### C — File type / size gate

| code | trigger | cause | dav | sev |
|---|---|---|---|---|
| `gate.extension` | drop a file | extension not in the AssetType's `allowed` | 403 | 🟠 |
| `gate.noExtension` | drop a file | filename has no extension, allow-list is set | 403 | 🟠 |
| `gate.maxBytes` | drop a large file | exceeds AssetType `constraints.maxBytes` | 403/413 | 🟠 |

- **`gate.extension` — user:** "‘{file}’ can't go in ‘{folder}’ — this folder
  only accepts {ext list} files."
- **`gate.maxBytes` — user:** "‘{file}’ is too large for ‘{folder}’ (limit
  {maxMB} MB)."

### D — Single vs. multiple semantics

| code | trigger | cause | dav | sev |
|---|---|---|---|---|
| `slot.occupied` | add a 2nd file | single-asset folder already holds one | 403 | 🔵 |
| `slot.hiddenOccupied` | add to a "seemingly empty" single folder | the linked asset exists but isn't readable | 403 | 🟠 |
| `slot.createUnreadable` | drop a file | created asset came back permission-filtered (no id) | 403 | 🔴 |

- **`slot.occupied` — user:** "‘{folder}’ holds a single file. To change it,
  drop a file with the **same name** (‘{existing}’) to replace it."
- **`slot.hiddenOccupied` — user:** "‘{folder}’ already contains a file you
  can't currently see. Refresh, or ask someone to remove it, before adding a
  new one."
- **`slot.createUnreadable` — log:** "Upload succeeded but the new asset's id
  isn't readable for {user} — missing `Asset:read`/content read on
  `system__assets`."

### E — Structure & verb limits

| code | trigger | cause | dav | sev |
|---|---|---|---|---|
| `struct.mkcol` | create a new folder | folders are config-derived | 403 | 🔵 |
| `struct.copy` | duplicate a file | COPY unsupported (v1) | 403 | 🔵 |
| `struct.moveScope` | move across folders / rename a folder | MOVE = rename-within-folder only | 403 | 🔵 |
| `struct.renameCollision` | rename onto an existing name | target name taken | 412 | 🔵 |
| `struct.renameExtension` | rename to a forbidden extension | new ext not allowed by AssetType | 403 | 🟠 |
| `struct.rootReadonly` | drop a file at the root / a structural folder | only asset folders are writable | 403 | 🔵 |

- **`struct.mkcol` — user:** "New folders can't be created here — the layout
  comes from herp. Put files into the existing folders instead."
- **`struct.copy` — user:** "Copying files inside the drive isn't supported.
  Download the file and drop it into the target folder instead."
- **`struct.moveScope` — user:** "You can rename a file within its folder, but
  not move it to another folder here."
- **`struct.renameExtension` — user:** "Can't rename to ‘{newname}’ — this
  folder only accepts {ext list} files."

### F — Locking

| code | trigger | cause | dav | sev |
|---|---|---|---|---|
| `lock.conflict` | save a file held by someone else | exclusive lock by another user | 423 | 🟠 |

- **`lock.conflict` — user:** "‘{file}’ is being edited by someone else right
  now. Try again once they're done."

### G — Transient / backend

| code | trigger | cause | dav | sev |
|---|---|---|---|---|
| `sys.embeddedConflict` | save into an embedded position | the position changed concurrently | 409 | 🟠 |
| `sys.unavailable` | any op | herp API 5xx / unreachable | 502 | 🔴 |

- **`sys.embeddedConflict` — user:** "This item just changed elsewhere.
  Reopen the folder and try again."
- **`sys.unavailable` — user:** "herp is briefly unavailable — your change
  wasn't saved. Try again in a moment." *(throttle hard: one/minute
  regardless of path.)*

---

## Never notify (client/OS noise — would spam)

Normal, must stay silent (they already 404/2xx without a warn log):

- Junk companions — `.DS_Store`, `._*`, `Thumbs.db`, `desktop.ini`, editor
  temp/lock files (`.crdownload`, `.part`, `.sb-*`, `~$*`, vim/emacs).
- macOS **package probes** — `<folder>/Contents` etc. for bundle-looking
  names (`… e.V`, `… B.V`).
- Stale-path `404` from a cached client listing.
- `PROPFIND Depth: infinity` refusals.
- `PROPPATCH` property refusals (207/403 per property by design).
- Successful overwrites, replacements, and normal listings.

---

## Message-authoring rules

1. **User text:** what happened + what to do next. No field names, no hids,
   no "validation", no HTTP codes. One or two sentences.
2. **Log text:** the exact field/entity/config key and the concrete fix.
   `variant` = severity, `category: "webdav"`, `details` carries path + user
   + verb + upstream status.
3. **Placeholders** resolved by the service: `{user}`, `{folder}`, `{file}`,
   `{existing}`, `{ext list}`, `{maxMB}`, `{mount}`, `{bundle}`, `{entity}`,
   `{field}`, `{assetType}`, `{record}`.
4. **Deep-link** (`source`) where it helps: point the user at the affected
   order / product / inquiry in the web UI.
5. **Language:** author in English; final display can go through herp's
   translation layer if the deployment is localized.
6. **Severity** drives the bell/badge and the log variant; keep `info` for
   "works as designed, just not what you tried" (verb limits) and reserve
   `error` for data-loss risk or hard blocks.

---

## Build outline (once approved)

1. **API — `POST /api/notifications/user`** (`NotificationResolver` +
   route): body `{ user, message, severity?, title?, source? }`; resolve the
   recipient's personal role (role named like the user) via `UserService`;
   permission = self OR `notification:create`; create the role notification.
   Add a small unit/route test.
2. **Service — a `Notifier`** (`src/notifier.ts`): `notify(credentials,
   {code, severity, userMessage, logMessage, placeholders})`. Fires channel 1
   (`/api/notifications/user`, recipient = acting user) and channel 2
   (`/api/system-log-messages`) with dedup `(userHid, verb, path, code)` +
   per-minute ceiling, both in-memory (like the locks / burst cache).
3. **Wire the cases** in `dav.ts` `sendApiError` + the resolver's known
   throws: map upstream reason → `causeCode` → message templates. Suppress
   the "Never notify" set (404s already are).
4. **Config** under `service.service.notifications` (above); default on,
   `minSeverity: "warning"`.

## Open (small)

- **Personal-role naming.** The API resolution assumes "one role titled like
  the user". Confirm the exact match field (username vs. realName) and the
  fallback when a user has no personal role (skip channel 1, still log).
- **`causeCode` extraction.** Some codes are known at our throw site
  (`slot.occupied`, `struct.*`); the `cfg.*` ones are inferred from the herp
  API error text — pattern-match the message (`"must be an array"`,
  `"must contain at least 1 items"`, `"Bundle … does not exist"`). Keep a
  small, tested matcher.
