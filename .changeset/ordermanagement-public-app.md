---
"herp-app-ordermanagement": minor
---

user: 🧾 The app brings the whole ordermanagement bundle: orders and their positions, price tables and the provided prices on products and variants, price rules, payment and delivery conditions and the tax matrix, with their forms, lists and detail pages. Before, it only resolved prices and an installation had to bring all of this itself.
user: 📨 New feature "Inquiries": customer inquiries with their positions, a kanban board, totals and prices. "Create Order" turns an inquiry into an order and copies its positions.
user: ⚠️ New feature "Complaints": complaints about orders, worked through the 8D steps. The order timeline shows the complaints of an order.
user: 🏷️ New feature "Customer articles": an end text, an own price table and a minimum order quantity per customer and product or variant, used by the price resolution. A variant shows the customers it belongs to.
user: 🎨 The price widgets use the new herp look.
user: 💶 Other apps provide prices as entries of the new field "Provided prices", one per app and key. The price chooser offers each one with its label, unfolds its tiers and opens the record behind it. An entry for some customers is offered right after the customer's price table.
user: 🔗 Each tier of a price table can follow the provided price, for example the article's calculation: one button per tier, one for all. A linked tier is green and always sells at the provided price that applies at its quantity. When the provided price is gone, the tier keeps its price and the table says so.
user: 🧮 The price table works the same on a product, a variant, a customer article info and a contract price: tiers, set price, provided price, deviation and the link.
user: 🫥 Without an app that provides prices, a form shows no trace of the provided prices: no label, no empty list.
user: 📂 The provided prices are folded at first, in forms and on pages: one line with their number unfolds them.
user: 🔍 The price table opens the record behind its provided price, for example the calculation result with its protocol.
user: 💶 The price of a position shows the unit price up front and the total in small below it. A typed price carries its currency behind it.
admin: 🧩 The three features are off at a first install. Switch them on in the install review or later on the app page.
admin: 🔗 The app needs the masterdata app with its features "Customers" and "Articles". It adds the price table and the provided prices to products and variants and the tax scheme to customers. What you added to these forms and lists stays.
admin: 🔑 The first install gives the default user role all rights on the content of ordermanagement. The install review shows this and has a switch to leave it out.
admin: ⚠️ The price widgets no longer call a price provider. The settings `providerApp` and `providerPath` are gone and the "Calculate" button with them. An app that provides prices writes its own entries into the field `providedPrices` and docks its own widget into the slot `priceProviders` of the price card.
admin: ⚠️ The field `calculatedPrice` is gone from order positions, inquiry positions, variants and products, and with it the frozen sources "calculated", "variantCalculated" and "productCalculated". The update takes the field out and leaves its stored values in the database. An installation whose own app wrote them moves them with its own data migration. Prices frozen with the old sources show as before.
admin: ⚙️ New setting "Price providers in order": when two apps provide a price on the same level, the app named first wins. Without it the older app wins.
admin: 🔑 The app asks for the right "List apps", so it offers only the provided prices of apps that are still installed.
admin: ⚠️ Customer article infos and tax rates belong to the ordermanagement bundle now. An installation that has them in masterdata moves the configuration and the content before it installs this version.
dev: 🧩 "Create Order" from an inquiry copies the positions with their price, tax and provided prices and sets `sourcePosition`. It no longer copies calculation results. An app that owns such records copies them in its own workflow.
dev: 🧩 An order has the field `paidAt` (date). It is empty while the order is not paid. A shop or a payment service sets it, and apps react to it with a workflow on the order.
dev: 🧩 New workflow node "Set provided price" (`setProvidedPrice`): sets or removes the entry of a provider and key in a list of provided prices, keeps its item id and answers whether the list changed. The contract for price providers is in the Readme.
user: ⚖️ A set tier of a price table is compared with the provided tier that applies at its quantity, not only with a tier of the same quantity. The form shows the provided price muted, with its quantity, when it has no tier of that very quantity.
user: 🔎 The price table of a customer article info shows the deviation from the provided price of its variant, else its product: per tier in the form, as a chip on pages and in lists.
dev: 🧩 A record of any app that uses the price table field and names an article (`variant` or `product`) but keeps no `providedPrices` uses the provided prices of that article: its tiers are compared with them and can follow them.
dev: 🔗 New field `linked` on a tier of the price table. The price resolution prices a linked tier with the provided tier that applies at its quantity, also in a customer's price table. A provider's entry without tiers is shown with its `messages`.
user: ⏳ While an app computes its price for a position, the price shows a spinner and changes once when the result is there, instead of first showing a price from the old result.
user: ⚠️ When an app could not compute its price for a position, the price leaves that app's old price out and shows a warning with its name.
dev: 🧩 A price provider's widget says that it computes on the widget channel `ordermanagement.price` (herp-widget 1.7.0). The price widget waits for it and resolves once. A failed run is `{ state: "failed" }`: the price widget leaves the provider's entry of the position out. On a host before widget API 1.7.0 the price widget loads without the channel. The contract is in the Readme.
dev: 🧩 The price workflow also writes when the plain `unitPrice` and `totalPrice` of an order position differ from its price. The price widget no longer sets `tax`, `unitPrice` and `totalPrice` in the form, which no form places.
user: 🎯 A provided price can have a condition, for example "only for positions of a certain category". It then prices a position by itself only where the condition is met, and stays in "Choose price source" for a choice by hand otherwise.
dev: 🎯 New field `filter` on an entry of `providedPrices` (the filter of a price rule over the position, as JSON). A candidate whose condition does not match carries `byChoice`. The conditions a position meets are part of its context hash.
