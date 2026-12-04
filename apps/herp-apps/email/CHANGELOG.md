# herp-app-email

## 0.6.1

### Patch Changes

- b603bf0: 🎨 The page of a conversation is built like the other record pages. Its assignment is a chip under the subject, the key facts stand in one strip and the mails follow below.
  🎨 The layout `mailThreadLayout` keeps its hid and gets a `headerMeta` page area, a strip for the key facts and a region for the mails. The display `mailThreadDisplay` maps its placements to the new slots, puts labels left and hides empty fields. New field widget `threadAssignmentChip` for the chip under the subject. The chip has a colour only when the field `threadAssignment` gives its items one.
- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [ced843b]
- Updated dependencies [3c40dcf]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0
  - herp-connect@1.2.3
  - herp-blocks@0.1.0
  - herp-app@1.3.3
  - herp-widget@1.1.1

## 0.6.0

### Minor Changes

- c718593: 🎨 The mail widgets (preview, body, html body, attachments) are built on herp-ui and look like the rest of herp.
  🎨 The widgets import herp-ui instead of MUI and style their own parts with CSS Modules (herp-widget 1.4.0); MUI and Emotion are gone from the app's dependencies. A spec keeps MUI and Emotion out of the widget sources.

### Patch Changes

- 8c139d1: 🎨 The badges of the mail displays use herp-ui colours: `primary` instead of `blue` and `amber` instead of `orange`. They look the same as before.
- 8a373dc: 🎨 A conversation shows its facts (dates, mails, assignment, linked records, category, assignees) in a card of three columns above its mails.
- 75a2814: 🧹 The displays of the app no longer carry the removed field design (`defaultFieldDesign`). They look the same.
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

## 0.5.4

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1
  - herp-app@1.3.1
  - herp-connect@1.2.1
  - herp-widget@1.0.3

## 0.5.3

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

## 0.5.2

### Patch Changes

- 8a92217: 🖼️ The background picture of a mail frame shows once in the top left corner again, instead of repeating over the whole mail. In dark mode the dark picture now replaces the light one, instead of lying below it.

## 0.5.1

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 0.4.1

### Patch Changes

- Updated dependencies [3932320]
- Updated dependencies [1eb8903]
- Updated dependencies [eebd112]
- Updated dependencies [eebd112]
- Updated dependencies [3932320]
- Updated dependencies [6d05389]
  - herp-app@1.1.0
  - herp-connect@1.1.0
  - herp-blocks@0.0.2
  - herp-types@0.0.2
  - herp-widget@1.0.1
