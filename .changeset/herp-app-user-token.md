---
"herp-app": minor
---
dev: 🪪 With `actAsUser: true` in the manifest (granted by the operator in the install or update review), a node's handler gets `request.userToken`, and `app.userConnector(request)` gives a route or a node a connector acting as the user — with that user's data rights, no administration except through workflows it starts, which run as the user.
