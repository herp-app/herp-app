# API Gateway

Publishes **endpoints** an administrator defines as a REST api with OpenAPI docs. A website, a
shop or another server reaches them through herp Cloud:

```
https://<slug>.cloud.herp.app/<prefix>/<path>
```

`<prefix>` is the app's public api prefix (suggested `gateway`, granted in the install review,
changed or taken away under **Public API** on the app's page). There are no endpoints without
authentication: a caller sends `Authorization: Bearer <keyId>.<secret>`, a herp api key of a
(technical) user with cloud access, registered as api client in the herp Cloud console. A browser
shop calls through its own server, which holds the key:
webshop → shop server (Bearer) → herp Cloud → gateway → herp.

## Endpoints

Defined as `endpoint` records in the setup persona (**API Gateway → Endpoints**). Each has a
path (one lowercase segment, unique), a label and description for the docs, the roles and users
that may call it (none means nobody), and its kind:

- **Data** on one target entity, with the operations it allows:
  - `GET /<path>` lists, exact filters on the filter fields as query parameters, `limit` (up to
    the result limit) and `offset`, in the endpoint's sort order. Answers `{ data, length }`.
  - `GET /<path>/<hid>` reads one record.
  - `POST /<path>` creates (201), `PATCH /<path>/<hid>` changes; the body may set the input
    fields only.
  - Answers are flat: `_hid` and the output fields as stored, a reference as its hid.
- **Action**: `POST /<path>` starts a workflow through its manual trigger with the body as data
  (only the input fields, when the endpoint names some) and answers `202 { jobId }`; `409` when
  the workflow's concurrency policy dropped the start.

Every call runs as the calling user (the app asks for `actAsUser`), so the instance's rights
apply on top of the endpoint's own check.

## Docs

- `GET /<prefix>/openapi.json`: the OpenAPI 3.1 document of the endpoints the caller may call.
- **API Gateway → API Docs** in herp: Swagger UI with every enabled endpoint, served by the app
  itself (no external assets).
- Both also list the file routes of herp (`POST /api/assets`, `GET /api/assets/{hid}/blob`). They
  stay on the root of the host, not under the prefix.

## Development

```
pnpm --filter herp-app-gateway dev     # needs a local herp api; the app registers itself
pnpm --filter herp-app-gateway test
pnpm --filter herp-app-gateway type-check
```
