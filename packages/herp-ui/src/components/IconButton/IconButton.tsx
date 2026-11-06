import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { cx } from "../../utils/cx";
import styles from "./IconButton.module.css";

/**
 * @file herp-ui IconButton: a round button holding one icon, on Base UI Button, the counterpart of
 * MUI's IconButton with the same props (`color`, `size`, `disabled`, the icon as children). Round per
 * corner rule A (icon buttons are something you choose); hover shows a soft circle, focus the kit's
 * 2px ring. An icon-only button needs an accessible name: pass `aria-label`, or wrap it in a Tooltip
 * with a text title, which sets the label for you (as MUI's Tooltip does). With `href` it renders a
 * native `<a>` in the same look (MUI's `component="a"`), since Base UI keeps links out of Button; a
 * disabled link loses its `href` and carries `aria-disabled`.
 */

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "color"> {
    /** Icon colour: `default` (muted, as MUI's action colour), `inherit`, `primary`, `error` or `warning`. */
    color?: "default" | "inherit" | "primary" | "error" | "warning";
    /** Diameter: `small` (32px), `medium` (36px, default) or `large` (40px); larger in the comfortable density. */
    size?: "small" | "medium" | "large";
    /** The icon, usually `<Icon name="…" size="md" />`. */
    children: React.ReactNode;
    /** Renders a link (`<a>`) instead of a button, e.g. `mailto:` or a website. */
    href?: string;
    /** Link target; `_blank` adds `rel="noopener noreferrer"` unless `rel` is set. */
    target?: React.AnchorHTMLAttributes<HTMLAnchorElement>["target"];
    /** Link relation. */
    rel?: string;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(props, ref) {
    const {
        color = "default",
        size = "medium",
        type = "button",
        href,
        target,
        rel,
        disabled = false,
        className,
        children,
        ...buttonProps
    } = props;

    if (href !== undefined) {
        return (
            <a
                {...(buttonProps as React.AnchorHTMLAttributes<HTMLAnchorElement>)}
                ref={ref as React.Ref<HTMLAnchorElement>}
                href={disabled ? undefined : href}
                target={target}
                rel={rel ?? (target === "_blank" ? "noopener noreferrer" : undefined)}
                aria-disabled={disabled || undefined}
                className={cx(styles.root, className)}
                data-color={color}
                data-size={size}
                data-disabled={disabled ? "" : undefined}
            >
                {children}
            </a>
        );
    }

    return (
        <BaseButton
            {...buttonProps}
            ref={ref}
            type={type}
            disabled={disabled}
            className={cx(styles.root, className)}
            data-color={color}
            data-size={size}
        >
            {children}
        </BaseButton>
    );
});

IconButton.displayName = "IconButton";
