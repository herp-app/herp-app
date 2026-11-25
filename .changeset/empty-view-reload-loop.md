---
"web": patch
---

user: 🐛 A page that hides its empty fields no longer loads an empty list on it again and again. Before, a card with a list without entries (for example "Latest inquiries" of a customer without inquiries) sent the same request about once a second for as long as the page was open.
dev: 🐛 A layout that hides an embedded view without entries keeps the view mounted now: the slot keeps its box and hides it, and the card keeps its collapsible structure (new `collapseDisabled` of the herp-ui SectionCard, which only takes the toggle away). Before, both were swapped for another element, React mounted the view again, the new view reported "not empty" until its data was back, and the layout flipped for ever.
