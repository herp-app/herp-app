import * as React from "react";
import { Avatar as BaseAvatar } from "@base-ui/react/avatar";
import { cx } from "../../utils/cx";
import { resolveAccentColor, type AccentColor } from "../../utils/accent";
import { contrastTextColor, parseHexColor } from "../../utils/color";
import styles from "./Avatar.module.css";

/**
 * @file herp-ui Avatar: a picture, initials or an icon in a circle, on Base UI Avatar, the
 * counterpart of MUI's Avatar with the same props (`src`, `alt`, `variant`, the fallback as
 * children). The fallback shows while the image loads or when it fails. `color` takes what a
 * configuration holds: an accent key of the palette (or another MUI colour name, mapped onto it), or a
 * freely picked hex value, on which the text turns white or near-black, whichever reads better.
 * `size` replaces MUI's sizing through `sx`. AvatarGroup stacks several and folds the rest into
 * "+N", like MUI's AvatarGroup.
 */

export interface AvatarProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "color"> {
    /** Image URL; without it (or when it fails) the children show. */
    src?: string;
    /** Alternative text of the image. */
    alt?: string;
    /** Shape: `circular` (default), `rounded` (4px corners) or `square`. */
    variant?: "circular" | "rounded" | "square";
    /** Diameter: `xsmall` (20px, a field's label line), `small` (24px), `medium` (32px, default) or `large` (40px). */
    size?: "xsmall" | "small" | "medium" | "large";
    /** Fill: an accent key (`teal`), another MUI colour name (`deepPurple`) or a hex value (`#7b1fa2`); default a neutral grey. */
    color?: AccentColor | string;
    /** Fallback content: initials or an `<Icon>`. */
    children?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Avatar = React.forwardRef<HTMLSpanElement, AvatarProps>(function Avatar(props, ref) {
    const { src, alt = "", variant = "circular", size = "medium", color, className, style, children, ...spanProps } = props;

    // A palette key styles through data-accent; a picked hex value through two custom properties.
    const accent = resolveAccentColor(color);
    const pickedFill = accent === undefined && color !== undefined && parseHexColor(color) ? color : undefined;
    const pickedStyle = pickedFill
        ? ({ ...style, "--avatar-fill": pickedFill, "--avatar-on-fill": contrastTextColor(pickedFill) } as React.CSSProperties)
        : style;

    return (
        <BaseAvatar.Root
            {...spanProps}
            ref={ref}
            className={cx(styles.root, className)}
            data-variant={variant}
            data-size={size}
            data-accent={accent}
            style={pickedStyle}
        >
            {src !== undefined && <BaseAvatar.Image className={styles.image} src={src} alt={alt} />}
            <BaseAvatar.Fallback className={styles.fallback} delay={src !== undefined ? 400 : 0}>
                {children}
            </BaseAvatar.Fallback>
        </BaseAvatar.Root>
    );
});

Avatar.displayName = "Avatar";

export interface AvatarGroupProps extends React.HTMLAttributes<HTMLDivElement> {
    /** Most avatars shown, the "+N" avatar included; default 5, as in MUI. */
    max?: number;
    /** Diameter of the "+N" avatar; give it the same size as the avatars. Default `medium`. */
    size?: AvatarProps["size"];
    /** The avatars. */
    children: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const AvatarGroup = React.forwardRef<HTMLDivElement, AvatarGroupProps>(function AvatarGroup(props, ref) {
    const { max = 5, size = "medium", className, children, ...divProps } = props;
    const avatars = React.Children.toArray(children).filter(React.isValidElement);
    const limit = Math.max(max, 2);
    const overflow = avatars.length > limit ? avatars.length - (limit - 1) : 0;
    const shown = overflow > 0 ? avatars.slice(0, limit - 1) : avatars;

    return (
        <div {...divProps} ref={ref} className={cx(styles.group, className)} data-size={size}>
            {shown}
            {overflow > 0 && <Avatar size={size}>{`+${overflow}`}</Avatar>}
        </div>
    );
});

AvatarGroup.displayName = "AvatarGroup";
