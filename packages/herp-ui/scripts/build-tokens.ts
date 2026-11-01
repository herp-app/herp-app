import { writeFileSync } from "fs";
import { fileURLToPath } from "url";
import * as Path from "path";
import { herpTokens } from "../src/tokens/tokens";
import { renderTokensCss } from "../src/tokens/renderTokensCss";

/**
 * @file Writes `src/tokens/tokens.css` from `src/tokens/tokens.ts`. Run after every token change
 * (`pnpm --filter herp-ui tokens`); `build` runs it first. The generated file is committed, because
 * the web app and the gallery read herp-ui from source.
 */

const target = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), "../src/tokens/tokens.css");
writeFileSync(target, renderTokensCss(herpTokens));
console.log(`Wrote ${Path.relative(process.cwd(), target)}`);
