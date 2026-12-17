<p align="center">
  <a href="https://herp.app"><img src="https://raw.githubusercontent.com/herp-app/herp-app/main/docs/assets/herp-logo.png" alt="herp" width="96" height="96"></a>
</p>

# herp-expressions

The expression language of [herp](https://herp.app). Forms, views, workflows and documents use it to
put values into a text: `{{context(record:/name)}}`.

The package reads such a text, resolves it against your data and writes it back.

## Install

```bash
npm install herp-expressions
```

## Use

```ts
import { hasExpressions, parse, resolve, stringify, type ResolverContext } from "herp-expressions";

const record = { name: "Example Ltd", positions: [{ qty: 3 }, { qty: 5 }] };

// You decide where the values come from: key and path arrive as they stand in the expression.
const context: ResolverContext = {
    resolvePath: (key, path) =>
        path.split("/").filter(Boolean).reduce<unknown>(
            (value, part) => (value as Record<string, unknown> | undefined)?.[part],
            key === "record" ? record : undefined,
        ),
};

resolve("Offer for {{context(record:/name)}}", context);     // "Offer for Example Ltd"

// One expression without text around it keeps the type of its value.
resolve("{{context(record:/positions/0/qty)}}", context);    // 3

// The second parameter is the fallback, the third changes the value.
resolve("{{context(record:/city;defaultValue:unknown)}}", context);   // "unknown"
resolve("{{context(record:/positions;;count)}}", context);            // 2

hasExpressions("plain text");                                // false
stringify(parse("Offer for {{context(record:/name)}}"));     // "Offer for {{context(record:/name;)}}"
```

`parse` never throws. A function it does not know stays text.

## Functions

| Expression | Value |
| --- | --- |
| `{{context(key:/path;fallback;transform)}}` | A value from the data. The fallback is `defaultValue:…` or `error:…`, the transform `count` or `truncate:40` |
| `{{date(now)}}`, `{{date(now-7d)}}`, `{{date(yyyy-MM)}}` | A moment relative to now, or today in this pattern |
| `{{config(path)}}` | A value of the server configuration |
| `{{index(name;5)}}` | The number of a counter, here with five digits. You draw the number and hand it in |
| `{{generate(12;abc123)}}` | A random text of this length from these characters |
| `{{t(text)}}` | A translated text |

`resolveDetailed` also tells you whether a fallback was used.

## License

Apache License 2.0, see [LICENSE](https://github.com/herp-app/herp-app/blob/main/packages/herp-expressions/LICENSE).
It gives no right to use the names and logos "herp" and "hERP" for your own product or service.
