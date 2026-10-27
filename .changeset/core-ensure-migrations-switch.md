---
"api": minor
"web": minor
---
admin: 🗂️ Saving in a designer or installing an app no longer writes a migration file for changes that consist only of `ensure*` operations. The config ymls already contain that state. Migrations that change data (`rename*`, `setDefault`, `remove*`, scripts) are still written and tracked. To get the ensure files back, e.g. while developing an app, set `configurationManagement.writeEnsureMigrations: true` in `config.<env>.json` or `configurationManagement__writeEnsureMigrations=true` in the environment.
