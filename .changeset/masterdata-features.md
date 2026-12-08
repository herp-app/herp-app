---
"herp-app-masterdata": minor
---

admin: 🧩 The masterdata app comes in parts: a small core and the features "Customers" (customers and their addresses), "Articles" (products, variants, product types and tax classes) and "Packaging" (packaging unit and rounding on a variant). A first install offers Customers and Articles switched on and Packaging off.
admin: 🔄 An installation of 0.1.0 keeps everything: the update finds the customers and the articles on the instance and keeps them on.
admin: 🧭 The menu "General" under "Masterdata" opens the dashboard. Before, it opened the variant form.
user: 🤝 The variant page and form have a card "Contract prices" next to "Customers & usage" (slot `contractPrices`). It stays hidden until an app that keeps contract prices fills it, and shows for variants with the role "sale" only.
dev: 🔗 Apps that build on masterdata name the feature in their `requires`, for example `{bundle: Bundle.6124a4aa8788c5b5028d333b, feature: Feature.6b12a0766f38c5e88040e87a}` for Customers.
user: 🛒 The variant page and form have the cards "Purchase" (role purchase) and "Production" (role production) below "Pricing" (slots `purchase-data`, `production-data`). Each stays hidden until something is placed in it.
user: 🧾 The packaging unit and its rounding sit below the price and its providers in the "Pricing" card (slot `price-details`).
