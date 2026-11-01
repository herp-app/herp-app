import "./styles.css";

/**
 * @file Public entry of herp-ui. Importing it loads the tokens and layer order (`styles.css`);
 * consumers of the built `lib/` import `herp-ui/styles.css` once instead. Components are exported
 * below, one line each — Base UI and React Aria are never re-exported.
 */

export { herpTokens } from "./tokens/tokens";
export type { HerpTokens, TokenGroup } from "./tokens/tokens";
export { Icon, type IconProps } from "./components/Icon/Icon";
export { TextField, type TextFieldProps } from "./components/TextField/TextField";
