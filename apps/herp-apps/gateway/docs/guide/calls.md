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

`GET /<prefix>/openapi.json` answers the OpenAPI document of the endpoints the caller may call.
In herp, **API Gateway → API Docs** shows them in Swagger UI.

Back to the [start](../index.md).
