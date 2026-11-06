---
"herp-connect": minor
---
dev: 🏢 Every call goes to a tenant: the one it names, else the tenant of the work in progress (`runInTenant`, which herp-app sets for a workflow node's job), else the installation's default. Writes (create, update, delete) take the `tenant` option like reads, and `tenant: null` reads the default tenant on purpose.
