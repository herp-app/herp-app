# herp-core

The code that only herp's own core (api, web, the phone app) and herp Cloud share: the herp Cloud
contract (`herp-core/cloud`), the phone shell entry (`herp-core/mobile`) and the helpers behind
schemas, forms, layouts, permissions and filters (`herp-core`).

Apps never need this package. Everything an app uses lives in `herp-types`, which is Apache 2.0
licensed. herp-core is private, is not published to npm and is licensed under the Functional Source
License (FSL-1.1-ALv2), like the rest of the core. See the `LICENSE.md` in the root of the repository.

Build it with `pnpm --filter herp-core build`; api, web and the phone app read its `lib/`.
