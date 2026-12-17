# herp-app-ordermanagement

## 0.3.3

### Patch Changes

- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-app@1.4.2
  - herp-connect@1.3.2
  - herp-widget@2.0.1

## 0.3.2

### Patch Changes

- 50ac53b: 💶 A customer price with provided prices of its own uses them. A customer article info, or a contract price of another app, that another app gives its own calculated price (for example one with the customer's surcharges) is compared with that price, and its linked tiers follow it, in the price table and in the price of a position. A customer price without provided prices of its own is compared with its article's, as before.
- d553606: 🗂️ The product page no longer shows the customer article infos. There it listed the infos of all its variants, which did not help. The variant page and the customer page show them as before. An install that has the list already keeps it until it is removed from the product display and form by hand.
- 82c2960: 🎨 A price set above the provided price shows its deviation in green now, a margin is good news. Before, it was yellow. A tier that follows the provided price is teal, the dark green of the palette, so the two stay apart. Below the provided price stays red.
- e6313fe: 🔗 A tier with a typed price no longer turns into a linked tier on save. Adding a smaller quantity in front of linked tiers, or setting a linked tier by hand again, saved the first tier as linked, because the save took over what the tier at the same place had before. Now a saved price table replaces its tiers as a whole.

## 0.3.1

### Patch Changes

- 👁️ A form whose record has a page shows a "View" button before "Save" and "Save & back". It opens the page without saving. The menus that open a record page are named "View" now, they were named "Show".
- cba7dc7: 💶 The price table display shows the tiers with the unit of the article. Several tiers are a small table ("from 100 pc | 11,00 €", the price per unit in the head), one price from the first unit on reads "12,50 € per pc". The unit is the article's own or the one of the variant a customer article info or a contract price names. Its symbol is translated ("pc" reads "Stk").
  💶 The provided prices and the chosen source of a position price show their tiers the same way, with the unit of the article.
  🗂️ Customer article infos show as cards on the customer, product and variant page, with the article or the customer, end text, minimum order quantity and tiers. Their page shows the customer on top and the price table in its own card.
  ⚙️ New setting `layout` on the price table display: `table` (default) or `line` for a table cell or a search result.
  🇩🇪 The texts of the price widgets that had no German translation have one now: "1 Kunde", "folgt", "Keine Preisstaffel" and the new tier texts.
- Updated dependencies [ebe0118]
  - herp-connect@1.3.1
  - herp-app@1.4.1

## 0.3.0

### Minor Changes

- e675025: 📄 New feature "PDF documents": the action "Create order confirmation PDF" on an order shows the editable texts of the template in a preview and files the PDF in the order's documents. A second run stores a new version of the same file.
  🧩 The feature needs the PDF Documents app and is off by default. Its template orderConfirmation comes from the task "Create default PDF templates". Roles need the right to run the workflow to see the button.
- 5dff1c3: 📄 New task "Create default PDF templates" on the app page: it creates the templates "orderConfirmation" and "quote" (with the feature Inquiries) in the PDF Documents app. It never changes an existing template: the new version then comes inactive under the key with the app version, for example "quoteV030".
- 5dff1c3: 🧾 The app brings the whole ordermanagement bundle: orders and their positions, price tables and the provided prices on products and variants, price rules, payment and delivery conditions and the tax matrix, with their forms, lists and detail pages. Before, it only resolved prices and an installation had to bring all of this itself.
  📨 New feature "Inquiries": customer inquiries with their positions, a kanban board, totals and prices. "Create Order" turns an inquiry into an order and copies its positions.
  ⚠️ New feature "Complaints": complaints about orders, worked through the 8D steps. The order timeline shows the complaints of an order.
  🏷️ New feature "Customer articles": an end text, an own price table and a minimum order quantity per customer and product or variant, used by the price resolution. A variant shows the customers it belongs to.
  🎨 The price widgets use the new herp look.
  💶 Other apps provide prices as entries of the new field "Provided prices", one per app and key. The price chooser offers each one with its label, unfolds its tiers and opens the record behind it. An entry for some customers is offered right after the customer's price table.
  🔗 Each tier of a price table can follow the provided price, for example the article's calculation: one button per tier, one for all. A linked tier is green and always sells at the provided price that applies at its quantity. When the provided price is gone, the tier keeps its price and the table says so.
  🧮 The price table works the same on a product, a variant, a customer article info and a contract price: tiers, set price, provided price, deviation and the link.
  🫥 Without an app that provides prices, a form shows no trace of the provided prices: no label, no empty list.
  📂 The provided prices are folded at first, in forms and on pages: one line with their number unfolds them.
  🔍 The price table opens the record behind its provided price, for example the calculation result with its protocol.
  💶 The price of a position shows the unit price up front and the total in small below it. A typed price carries its currency behind it.
  🧩 The three features are off at a first install. Switch them on in the install review or later on the app page.
  🔗 The app needs the masterdata app with its features "Customers" and "Articles". It adds the price table and the provided prices to products and variants and the tax scheme to customers. What you added to these forms and lists stays.
  🔑 The first install gives the default user role all rights on the content of ordermanagement. The install review shows this and has a switch to leave it out.
  ⚠️ The price widgets no longer call a price provider. The settings `providerApp` and `providerPath` are gone and the "Calculate" button with them. An app that provides prices writes its own entries into the field `providedPrices` and docks its own widget into the slot `priceProviders` of the price card.
  ⚠️ The field `calculatedPrice` is gone from order positions, inquiry positions, variants and products, and with it the frozen sources "calculated", "variantCalculated" and "productCalculated". The update takes the field out and leaves its stored values in the database. An installation whose own app wrote them moves them with its own data migration. Prices frozen with the old sources show as before.
  ⚙️ New setting "Price providers in order": when two apps provide a price on the same level, the app named first wins. Without it the older app wins.
  🔑 The app asks for the right "List apps", so it offers only the provided prices of apps that are still installed.
  ⚠️ Customer article infos and tax rates belong to the ordermanagement bundle now. An installation that has them in masterdata moves the configuration and the content before it installs this version.
  🧩 "Create Order" from an inquiry copies the positions with their price, tax and provided prices and sets `sourcePosition`. It no longer copies calculation results. An app that owns such records copies them in its own workflow.
  🧩 An order has the field `paidAt` (date). It is empty while the order is not paid. A shop or a payment service sets it, and apps react to it with a workflow on the order.
  🧩 New workflow node "Set provided price" (`setProvidedPrice`): sets or removes the entry of a provider and key in a list of provided prices, keeps its item id and answers whether the list changed. The contract for price providers is in the Readme.
  ⚖️ A set tier of a price table is compared with the provided tier that applies at its quantity, not only with a tier of the same quantity. The form shows the provided price muted, with its quantity, when it has no tier of that very quantity.
  🔎 The price table of a customer article info shows the deviation from the provided price of its variant, else its product: per tier in the form, as a chip on pages and in lists.
  🧩 A record of any app that uses the price table field and names an article (`variant` or `product`) but keeps no `providedPrices` uses the provided prices of that article: its tiers are compared with them and can follow them.
  🔗 New field `linked` on a tier of the price table. The price resolution prices a linked tier with the provided tier that applies at its quantity, also in a customer's price table. A provider's entry without tiers is shown with its `messages`.
  ⏳ While an app computes its price for a position, the price shows a spinner and changes once when the result is there, instead of first showing a price from the old result.
  ⚠️ When an app could not compute its price for a position, the price leaves that app's old price out and shows a warning with its name.
  🧩 A price provider's widget says that it computes on the widget channel `ordermanagement.price` (herp-widget 1.7.0). The price widget waits for it and resolves once. A failed run is `{ state: "failed" }`: the price widget leaves the provider's entry of the position out. On a host before widget API 1.7.0 the price widget loads without the channel. The contract is in the Readme.
  🧩 The price workflow also writes when the plain `unitPrice` and `totalPrice` of an order position differ from its price. The price widget no longer sets `tax`, `unitPrice` and `totalPrice` in the form, which no form places.
  🎯 A provided price can have a condition, for example "only for positions of a certain category". It then prices a position by itself only where the condition is met, and stays in "Choose price source" for a choice by hand otherwise.
  🎯 New field `filter` on an entry of `providedPrices` (the filter of a price rule over the position, as JSON). A candidate whose condition does not match carries `byChoice`. The conditions a position meets are part of its context hash.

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
- Updated dependencies [13489d2]
- Updated dependencies [3e52184]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-app@1.4.0
  - herp-widget@2.0.0
  - herp-connect@1.3.0

## 0.2.7

### Patch Changes

- ced843b: 🐛 herp-connect sends `populateLevel` under the name the API reads. Before, it sent `populateByLevel`, the API dropped it and a read never populated.
  💶 The ordermanagement price loader reads each record unpopulated and uses it in its stored shape. With populated reads every frozen position looked changed, and the price workflow would start itself again and again.
- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [ced843b]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0
  - herp-connect@1.2.3
  - herp-app@1.3.3
  - herp-widget@1.1.1

## 0.2.6

### Patch Changes

- 1933813: 🩹 The price table shows the name of the unit again with herp 0.14.0 or newer. That core gives the items of a choice field as documents, and the price table showed "Price per [object Object]". It now reads the label in both shapes, so it also works with an older core.
- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [cd35744]
- Updated dependencies [6759d10]
  - herp-types@0.2.0
  - herp-widget@1.1.0
  - herp-app@1.3.2
  - herp-connect@1.2.2

## 0.2.5

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1
  - herp-app@1.3.1
  - herp-connect@1.2.1
  - herp-widget@1.0.3

## 0.2.4

### Patch Changes

- Updated dependencies [61e0081]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [66a8734]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [5cee604]
- Updated dependencies [3cbb3ea]
- Updated dependencies [3cbb3ea]
  - herp-types@0.1.0
  - herp-app@1.3.0
  - herp-connect@1.2.0
  - herp-widget@1.0.2

## 0.2.3

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 0.2.2

### Patch Changes

- Updated dependencies [3932320]
- Updated dependencies [1eb8903]
- Updated dependencies [eebd112]
- Updated dependencies [eebd112]
- Updated dependencies [3932320]
- Updated dependencies [6d05389]
  - herp-app@1.1.0
  - herp-connect@1.1.0
  - herp-types@0.0.2
  - herp-widget@1.0.1

## 0.2.1

### Patch Changes

- Updated dependencies [ab5e080]
  - herp-connect@1.0.1
  - herp-app@1.0.3

## 0.1.3

### Patch Changes

- 🧾 A document states its totals: the new document-totals node sums net, tax per rate and gross over the primary and optional positions and picks the prices each position shows — gross for private customers, net for businesses.
- 🧮 A position that was priced before its article had a tax class gets its tax on the next price run: a tax that comes out different now counts as a change, which also covers a changed rate in the matrix or a customer's scheme.

## 0.1.2

### Patch Changes

- 💶 The price widgets send the attributes as typed: the position's documents are composed from the form's current values, so a price provider no longer calculates with the attributes as they were loaded.
