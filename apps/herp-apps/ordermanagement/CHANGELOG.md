# herp-app-ordermanagement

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
