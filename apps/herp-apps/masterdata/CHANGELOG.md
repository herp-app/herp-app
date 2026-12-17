# herp-app-masterdata

## 0.2.2

### Patch Changes

- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-app@1.4.2
  - herp-connect@1.3.2

## 0.2.1

### Patch Changes

- 👁️ A form whose record has a page shows a "View" button before "Save" and "Save & back". It opens the page without saving. The menus that open a record page are named "View" now, they were named "Show".
- Updated dependencies [ebe0118]
  - herp-connect@1.3.1
  - herp-app@1.4.1

## 0.2.0

### Minor Changes

- bd0be97: 🧩 The masterdata app comes in parts: a small core and the features "Customers" (customers and their addresses), "Articles" (products, variants, product types and tax classes) and "Packaging" (packaging unit and rounding on a variant). A first install offers Customers and Articles switched on and Packaging off.
  🔄 An installation of 0.1.0 keeps everything: the update finds the customers and the articles on the instance and keeps them on.
  🧭 The menu "General" under "Masterdata" opens the dashboard. Before, it opened the variant form.
  🤝 The variant page and form have a card "Contract prices" next to "Customers & usage" (slot `contractPrices`). It stays hidden until an app that keeps contract prices fills it, and shows for variants with the role "sale" only.
  🔗 Apps that build on masterdata name the feature in their `requires`, for example `{bundle: Bundle.6124a4aa8788c5b5028d333b, feature: Feature.6b12a0766f38c5e88040e87a}` for Customers.
  🛒 The variant page and form have the cards "Purchase" (role purchase) and "Production" (role production) below "Pricing" (slots `purchase-data`, `production-data`). Each stays hidden until something is placed in it.
  🧾 The packaging unit and its rounding sit below the price and its providers in the "Pricing" card (slot `price-details`).
- 82a627c: 📝 A variant has a new field "Description" under its title, a few lines of plain text on what the variant is.
  📝 The field "Description intern" is now called "Internal information" and takes plain text over several lines instead of Markdown, on products and on variants.

### Patch Changes

- 5bfde21: 🇩🇪 The masterdata and ordermanagement apps speak German: each ships the German texts of its forms, pages, lists, fields, menus, workflows and widgets. An install merges them into the translations of the bundle, the app wins for the keys it ships.
- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [21a928d]
- Updated dependencies [1a6e4a2]
- Updated dependencies [f57bceb]
- Updated dependencies [716faa0]
- Updated dependencies [b9940c2]
- Updated dependencies [96e148c]
- Updated dependencies [a681616]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-app@1.4.0
  - herp-connect@1.3.0
