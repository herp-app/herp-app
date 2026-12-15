---
"herp-app-integrator": patch
---

🔁 Live sync: a new AvERP record no longer arrives several times. Creating, saving and printing it leaves several change entries, and each of them created the record in herp when they ran side by side. Now the changes of one record run one after another, and a poll hands each changed row on once.
🧩 This also holds across tables: two tables that write the same record, like orders (V_BAUF) and the order status (BAUF), wait for each other. A change that comes in while its row syncs brings exactly one more sync with the newest values.
