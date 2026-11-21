import * as React from "react";
import { cx } from "../../utils/cx";
import { TEXT_VARIANT_STYLES, type TextVariant } from "../Text/Text";
import textStyles from "../Text/Text.module.css";
import styles from "./Link.module.css";

/**
 * @file herp-ui Link: a text link, the counterpart of MUI's Link with the same props (`href`,
 * `underline`, `color`, `variant`, `component`, `target`). It is a native `<a>` (no Base UI part is
 * needed for a link) or, with `component="button"`, a native button that looks like a link for
 * actions without a URL. The text style follows `variant` through Text's styles (default: the
 * surrounding font, as in MUI). `target="_blank"` adds `rel="noopener noreferrer"` unless `rel` is set.
 */

export interface LinkProps extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "color"> {
    /** Underline: `always` (default, as in MUI), `hover` or `none`. */
    underline?: "always" | "hover" | "none";
    /** Colour: `primary` (the readable blue, default), `inherit`, `text` or `muted`. */
    color?: "primary" | "inherit" | "text" | "muted";
    /** Text style or MUI variant name; default `inherit` (the surrounding font). */
    variant?: TextVariant;
    /** `a` (default) or `button` for an action that has no URL. */
    component?: "a" | "button";
    /** Only with `component="button"`: disables the action. */
    disabled?: boolean;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Link = React.forwardRef<HTMLElement, LinkProps>(function Link(props, ref) {
    const {
        underline = "always",
        color = "primary",
        variant = "inherit",
        component = "a",
        disabled = false,
        target,
        rel,
        className,
        children,
        ...linkProps
    } = props;

    const look = {
        className: cx(textStyles.root, styles.root, className),
        "data-style": variant === "inherit" ? undefined : TEXT_VARIANT_STYLES[variant],
        "data-underline": underline,
        "data-link-color": color,
    };

    if (component === "button") {
        // A button has no URL: drop the anchor-only attributes, keep handlers, aria-* and data-*.
        const { href, hrefLang, download, ping, referrerPolicy, media, type, ...buttonProps } = linkProps;
        void [href, hrefLang, download, ping, referrerPolicy, media, type];
        return (
            <button
                {...(buttonProps as React.ButtonHTMLAttributes<HTMLButtonElement>)}
                {...look}
                ref={ref as React.Ref<HTMLButtonElement>}
                type="button"
                disabled={disabled}
            >
                {children}
            </button>
        );
    }

    return (
        <a
            {...linkProps}
            {...look}
            ref={ref as React.Ref<HTMLAnchorElement>}
            target={target}
            rel={rel ?? (target === "_blank" ? "noopener noreferrer" : undefined)}
        >
            {children}
        </a>
    );
});

Link.displayName = "Link";
