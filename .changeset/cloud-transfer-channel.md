---
"api": minor
"web": minor
"herp-types": minor
---

admin: ☁️ Large files go through herp Cloud. An upload to `/api/assets` (new asset, new version, preview) or a download of a blob, a preview or an older version streams through a connection of its own, far above the old limit of 1 MiB. The api key works as before. The herp Cloud plan sets the limits (by default 1 GiB per file, 4 at once, 30 minutes).
dev: ☁️ Transfer channel: the relay sends `transfer` over the tunnel, the core checks it like an envelope (allowlist, entitlement, Bearer bridge), acks it and dials `<relay>/transfer/<id>` with a fresh instance token. The request body and the answer stream over that socket with backpressure, and the core runs it through `inject` with streams, so the envelope guard, the auth and the rights apply unchanged. The handshake names the capability `transfer`, so an older relay sends no transfers. The audit line of a transfer has `bytesIn` and `bytesOut`.
dev: 🧰 herp-types: `cloud/transfer.ts` with the transfer routes, headers, limits (`cloudTransferLimits` from the features `relay.transfersAtOnce`, `relay.transferMaxMiB`, `relay.transferMaxMinutes`), ids, close codes and control frames; the socket event `transfer` and `ICloudSocketAuth.capabilities`.
dev: 🔧 The app proxy types its websocket options for `@fastify/http-proxy`, whose real types the new `@types/ws` brings in.
