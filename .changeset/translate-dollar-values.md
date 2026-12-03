---
"herp-expressions": patch
"web": patch
---

user: 🐛 A translated text keeps a value with `$&`, `$'` or `$$` in it as it is. Before, such a value (a question, a name) was mangled when it was put into the text.
