<img src="https://herp.app/herp-logo.svg" width="200">

# Masterdata

The base data other apps build on: customers with their addresses, products with their variants and
product types, and tax classes. The app delivers configuration only. It runs no logic of its own.

## What it brings

- **Customers** (`masterdata__customers`) with number, type, contact data, logo, a manager and their
  **addresses** (`masterdata__addresses`), one of them the default for shipping and one for billing.
- **Products** (`masterdata__product`) and their **variants** (`masterdata__productVariant`). A
  **product type** (`masterdata__productType`) says which attributes a product of that type has:
  variation attributes tell its variants apart, specification attributes describe them.
- **Tax classes** (`masterdata__taxes`), named by a product or a variant.
- Forms, displays, views, menus and timelines for all of them, and the persona "Manage Masterdata".

What is not here on purpose: prices, tax rates, customer conditions and everything about orders.
These come with the ordermanagement app, which adds its fields to the products, variants and
customers of this app.

## Adding to it

Other apps and the installation add to what this app delivers, and an update keeps what they added:

- **Fields** are docked into the entities (an entity's `fields` map only grows).
- **Placements** go into the forms and displays. The layouts have named slots for this, for example
  `price-data` on the variant form.
- **Columns, actions, enum items and timeline sources** are merged the same way.

An app docks by shipping a config object with the hid, type, name and bundle of the object here and
only what it adds. See the SDK's [Readme](../../../packages/herp-app/Readme.md).

## The numbers

The number formats of customers, products and variants are written when the app is installed
first. After that they belong to the installation: change them in the field designer, an update of
the app keeps them.

## Layout

```
manifest.yml     identity, version, what every user gets on the content
config/          the delivered bundle as plain yml
releases/        one markdown note per version
src/index.ts     the process: registers with the core, nothing else
```

## Develop

```
pnpm install
pnpm --filter herp-app-masterdata dev     # runs against a local core on :5050
```

Then install the app under Apps in herp.
