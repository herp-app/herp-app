---
"api": minor
"web": minor
---
admin: 🔗 An app says in its bundle and in each of its features what it builds on (`requires`): another app, or a feature of an app. An install, an update or the switch-on of a feature checks this before it writes anything. A needed app that is missing stops the run with a line that says what to install first.
admin: 🔗 When a needed feature of an installed app is off, the install, update or switch-on turns it on in that app first and writes this to the system log. A reapply or reconcile never turns on a feature of another app, it stops and names the feature.
admin: 🛡️ An object of an app may point at or dock into only these: its own core or feature, the core of its bundle, what these name in `requires`, and system objects. The targets of its migrations follow the same rule. An install, an update or a switch-on stops with a line that says what to add to `requires`. A reapply or reconcile of a version that is already installed goes on and writes these lines as warnings.
admin: ⏳ A run that needs an app which is busy with another run at the same moment stops before it writes anything and says to try again when that run is done. This holds also for a feature that is on by default.
admin: 🔌 An app can bring optional features. The install and update review list them with a checkbox each, say what each feature needs, show what the app itself needs (Requirements), and show what the run also switches on in other apps.
admin: 🔌 The page of an installed app with features has a Features tab. It shows the state of each feature, and its button switches on more features later, with the steps and the log of the run as in an install. Like an install, this needs the right to install apps.
