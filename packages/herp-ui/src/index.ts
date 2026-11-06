import "./styles.css";

/**
 * @file Public entry of herp-ui. Importing it loads the tokens and layer order (`styles.css`);
 * consumers of the built `lib/` import `herp-ui/styles.css` once instead. Components are exported
 * below, one line each — Base UI and React Aria are never re-exported.
 */

export { herpTokens } from "./tokens/tokens";
export type { HerpTokens, TokenGroup } from "./tokens/tokens";
export { Button, type ButtonProps } from "./components/Button/Button";
export { Grid, type GridElement, type GridProps, type GridSpacing, type GridSpan } from "./components/Grid/Grid";
export { Icon, type IconProps } from "./components/Icon/Icon";
export { IconButton, type IconButtonProps } from "./components/IconButton/IconButton";
export { Link, type LinkProps } from "./components/Link/Link";
export { Stack, type StackElement, type StackProps, type StackSpacing } from "./components/Stack/Stack";
export {
    Text,
    TEXT_VARIANT_STYLES,
    type TextColor,
    type TextElement,
    type TextLegacyVariant,
    type TextProps,
    type TextStyle,
    type TextVariant,
} from "./components/Text/Text";
export { TextField, type TextFieldProps } from "./components/TextField/TextField";
export { Tooltip, type TooltipPlacement, type TooltipProps } from "./components/Tooltip/Tooltip";
