---
title: Call an endpoint
---

# Call an endpoint

There are no endpoints without authentication. A caller sends
`Authorization: Bearer <keyId>.<secret>`, the herp api key of a (technical) user with cloud access,
registered as api client in the herp Cloud console. A shop in the browser calls through its own
server, which holds the key.

| Call | What it does |
| --- | --- |
| `GET /<path>` | Lists records. Answers `{ data, length }`. |
| `GET /<path>/<hid>` | Reads one record. |
| `POST /<path>` | Creates a record (Data) or starts the workflow (Action, answers `202 { jobId }`). |
| `PATCH /<path>/<hid>` | Changes a record. |

`GET /<prefix>/openapi.json` answers the OpenAPI document of the endpoints the caller may call
and of the file routes of herp.
In herp, **API Gateway → API Docs** shows them in Swagger UI.

## Files

Files do not go through the prefix. They use the asset routes of herp on the same host, with the
same api key. The API Docs list them in the section **herp files**.

| Call | What it does |
| --- | --- |
| `POST https://<slug>.cloud.herp.app/api/assets` | Uploads a file. Multipart with `assetType` (the hid of the asset type), an optional `meta` (JSON) and `file`. Answers the new asset with its `_hid`. |
| `GET https://<slug>.cloud.herp.app/api/assets/<hid>/blob` | Downloads the file. `Range` works. |

Send `assetType` and `meta` before `file`. herp reads only the fields that come before the file.
Without `assetType` before it the upload fails, and a `meta` after it is lost. curl sends the
parts in the order of the `-F` options:

```
curl https://<slug>.cloud.herp.app/api/assets \
  -H "Authorization: Bearer <keyId>.<secret>" \
  -F "assetType=<hid of the asset type>" \
  -F 'meta={"<field>":"<value>"}' \
  -F "file=@invoice.pdf"
```

The hid of the asset type comes from the asset field of the target entity. The API Docs show an
asset field as the `_hid` of an uploaded file, but not its asset type. Ask the administrator for
the hid of the asset type of that field.

To link a file to a record, upload it first and send its `_hid` in the asset field of the `POST`
or `PATCH`. A field with several files takes a list of `_hid`s. The user of the key needs the
rights on the asset type.

A large file streams through a connection of its own, by default up to 1 GiB, 4 at once and 30
minutes per file. The herp Cloud plan can set other limits. A core without this channel carries at
most 1 MiB per request.

Back to the [start](../index.md).
