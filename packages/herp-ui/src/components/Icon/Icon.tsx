import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./Icon.module.css";

/**
 * @file herp-ui Icon: one Material Icons font ligature (`<Icon name="mail_outline" />`), the same
 * icon source configurations already use. The consumer provides the "Material Icons" @font-face
 * (apps/web/src/index.css, the gallery's own CSS). Decorative by default (`aria-hidden`); with a
 * `label` it becomes `role="img"` with that accessible name.
 */

export interface IconProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
    /** Material Icons ligature name, e.g. "mail_outline". */
    name: string;
    /** 16 / 20 / 24px via --herp-size-icon-sm|md|lg; default "lg". */
    size?: "sm" | "md" | "lg";
    /** Accessible name; without it the icon is hidden from assistive technology. */
    label?: string;
}

export const Icon = React.forwardRef<HTMLSpanElement, IconProps>(function Icon(props, ref) {
    const { name, size = "lg", label, className, ...spanProps } = props;

    const accessibility: React.HTMLAttributes<HTMLSpanElement> = label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true };

    return (
        <span
            ref={ref}
            className={cx(styles.icon, className)}
            data-size={size}
            // The ligature text is a glyph name, not prose: keep page translation away from it.
            translate="no"
            {...accessibility}
            {...spanProps}
        >
            {name}
        </span>
    );
});

Icon.displayName = "Icon";
