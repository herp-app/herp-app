# Contributing to herp

Thank you for your interest in herp. Bug reports, ideas, translations and code are welcome.

herp is in early development and is maintained by one person. Answers can take a while, and not
every pull request will be merged. There is no right to free support.

## Report a bug or suggest an idea

Open an [issue](https://github.com/herp-app/herp-app/issues). For a bug, please add:

- the herp version, and the app and its version if an app is involved,
- what you did, what you expected and what happened instead,
- logs or screenshots, without passwords, keys or data of real people.

Do not report security problems in an issue. [SECURITY.md](SECURITY.md) says how to do that.

## Before you write code

- **Small fixes:** just open a pull request.
- **Anything bigger:** open an issue first and wait for an answer. This saves you work on something
  that does not fit.
- **An app of your own** does not have to live in this repository. You can build it with the
  packages on npm, for example [herp-app](https://www.npmjs.com/package/herp-app), and choose its
  license yourself.

Some rules shape what can be merged:

- The core holds only generic features. Business logic belongs into the configuration, above all
  into workflows, or into an app.
- Code, comments and texts in the repository are in English.
- TypeScript `any` is not allowed, also not in tests.
- Every change in behaviour comes with a test.

## Set up

You need Node.js 24 (see `.nvmrc`) and pnpm 10.

```bash
pnpm install
pnpm --filter herp-ui tokens
pnpm turbo run build --filter='./packages/**'
```

Apps and the core read the packages from their `lib` folder. After a change in `packages/`, build
that package again.

To run herp, you also need MongoDB and Meilisearch. Copy
`apps/api/serverconfig/config.example.json` to `config.dev.json` in the same folder and set your
own addresses and keys there. This file replaces the defaults, so keep all of its sections. Then start both parts, each in its own terminal:

```bash
pnpm --filter api dev
pnpm --filter web dev
```

herp then runs on `http://localhost:5050`.

## Check your change

Run the checks for the parts you changed, for example for the web app:

```bash
pnpm --filter web test
pnpm --filter web type-check
pnpm lint
```

GitHub runs all checks again on your pull request. If you changed a schema or a design token, also
run `pnpm --filter api dump-schemas` or `pnpm --filter herp-ui tokens` and commit the result.

## Pull requests

- One topic per pull request.
- Add a changeset with `pnpm changeset` if users, admins or app developers will notice the change.
  [docs/RELEASING.md](docs/RELEASING.md) explains the bump and the tags `user:`, `admin:` and
  `dev:`.
- Do not change version numbers, they are set with a release.

## Contributor License Agreement

Before your first pull request can be merged, you accept the [Contributor License Agreement](CLA.md)
once. A bot posts a link in the pull request, you sign in with GitHub and confirm.

In short: you keep the copyright to your work, and herp may use it and publish it under any
license, including commercial ones. herp needs this because its parts have different licenses and
each release of the core becomes Apache 2.0 after two years.

The signatures are collected with [CLA Assistant](https://cla-assistant.io), a free service of SAP.
It stores your GitHub account, the fields you fill in and the time you signed.
