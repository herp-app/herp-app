---
"api": minor
"web": minor
---
admin: 🪪 An app whose manifest asks for `actAsUser` may act as the user it works for, with that user's permissions, once the operator granted it in the install or update review: requests through the app proxy carry a two-minute user token, app node calls one that lasts the node's timeout plus a minute (at most an hour); the core accepts it only together with that app's own signature, a token passed on through another app never outlives the one it came with, and records written with it name the user.
admin: 🛡️ An app acting as a user can neither manage identities nor administer the installation — except through workflows it starts, which run as the user: it keeps the user's data rights, an administrator's included, but users, roles, tenants, api keys and device sessions, apps, core updates, migrations, counters, herp Cloud and every configuration write (entities, bundles, forms, views, workflows, …) are refused.
admin: 🔒 An app can no longer ship a workflow's `runAs`, in its configuration or in a migration: only the operator picks the user a workflow runs as.
admin: 🔒 The app proxy no longer passes an app's own signature or a client-sent user token on to an app.
