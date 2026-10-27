# herp-app-ordermanagement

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
