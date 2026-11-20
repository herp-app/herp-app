---
"herp-connect": patch
"herp-app-ordermanagement": patch
---
dev: 🐛 herp-connect sends `populateLevel` under the name the API reads. Before, it sent `populateByLevel`, the API dropped it and a read never populated.
dev: 💶 The ordermanagement price loader reads each record unpopulated and uses it in its stored shape. With populated reads every frozen position looked changed, and the price workflow would start itself again and again.
