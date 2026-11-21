import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { cx } from "../../utils/cx";
import { resolveAccentColor, type AccentColor } from "../../utils/accent";
import { parseHexColor, tintColor } from "../../utils/color";
import { Icon } from "../Icon/Icon";
import styles from "./Chip.module.css";

/**
 * @file herp-ui Chip and StatusChip: a short label in a pill (corner rule A), the counterpart of MUI's
 * Chip with the same props (`label`, `size`, `variant`, `color`, `icon`, `avatar`, `onClick`,
 * `onDelete`). `filled` is the designer's soft look: a tint of the colour behind text in that colour
 * (status, lifecycle); `outlined` is a 1px control border (roles, tags). `color` takes a semantic
 * name (`error`, `warning`, `success`, `info`), an accent key, another MUI colour name, or a picked
 * hex value (soft tint with a dot in the picked colour, text in the normal text colour so it always
 * reads). With `onClick` the chip is a Base UI Button; `selected` gives it the kit's selected look
 * (filter chips). `onDelete` (with its translated `deleteLabel`) adds a remove button and wins over
 * `onClick`. StatusChip is a small filled Chip.
 */

/** Semantic names mapped onto the accent palette. */
const SEMANTIC: Readonly<Record<string, AccentColor>> = {
    error: "red",
    warning: "amber",
    success: "green",
    info: "primary",
};

interface ChipBaseProps extends Omit<React.HTMLAttributes<HTMLElement>, "color" | "onClick"> {
    /** The text, already translated. */
    label: React.ReactNode;
    /** `small` (24px, default in herp) or `medium` (32px). */
    size?: "small" | "medium";
    /** `filled` (soft tint, default) or `outlined`. */
    variant?: "filled" | "outlined";
    /** `default` (neutral), a semantic name, an accent key, another MUI colour name or a hex value. */
    color?: "default" | "error" | "warning" | "success" | "info" | AccentColor | string;
    /** Icon before the label, usually `<Icon name="…" size="sm" />`. */
    icon?: React.ReactNode;
    /** Avatar before the label (a small Avatar). */
    avatar?: React.ReactNode;
    /** Makes the chip a button. */
    onClick?: (event: React.MouseEvent<HTMLElement>) => void;
    /** Pressed state of a clickable chip (filter chips): the kit's selected look and `aria-pressed`. */
    selected?: boolean;
    disabled?: boolean;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

/** A remove button needs its own translated name, so `deleteLabel` comes with `onDelete`. */
type ChipDeleteProps =
    | { onDelete?: undefined; deleteLabel?: undefined }
    | {
        /** Adds a remove button after the label; takes precedence over `onClick`. */
        onDelete: (event: React.MouseEvent<HTMLElement>) => void;
        /** Accessible name of the remove button, already translated (e.g. "Remove Sale"). */
        deleteLabel: string;
    };

export type ChipProps = ChipBaseProps & ChipDeleteProps;

/**
 * The colour of a chip as its attributes: an accent key (semantic names and other MUI names mapped),
 * or a picked hex value as custom properties. Internal to the kit (also used by Autocomplete's chips).
 */
export function chipColorAttributes(color: string | undefined, style?: React.CSSProperties): {
    accent: AccentColor | undefined;
    picked: string | undefined;
    style: React.CSSProperties | undefined;
} {
    // Own keys only: a name an object inherits ("toString") is no semantic colour.
    const semantic = color && Object.hasOwn(SEMANTIC, color) ? SEMANTIC[color] : undefined;
    const accent = !color || color === "default" ? undefined : semantic ?? resolveAccentColor(color);
    const picked = color && color !== "default" && accent === undefined && parseHexColor(color) ? color : undefined;
    return {
        accent,
        picked,
        style: picked ? ({ ...style, "--chip-dot": picked, "--chip-tint": tintColor(picked, 0.16) } as React.CSSProperties) : style,
    };
}

export const Chip = React.forwardRef<HTMLElement, ChipProps>(function Chip(props, ref) {
    const {
        label,
        size = "small",
        variant = "filled",
        color = "default",
        icon,
        avatar,
        onClick,
        selected,
        onDelete,
        deleteLabel,
        disabled = false,
        className,
        style,
        ...elementProps
    } = props;

    const { accent, picked, style: pickedStyle } = chipColorAttributes(color, style);

    const look = {
        className: cx(styles.root, className),
        style: pickedStyle,
        "data-size": size,
        "data-variant": variant,
        "data-accent": accent,
        "data-picked": picked ? "" : undefined,
        "data-selected": selected ? "" : undefined,
        "data-disabled": disabled ? "" : undefined,
    };

    const content = (
        <>
            {avatar !== undefined && <span className={styles.avatar}>{avatar}</span>}
            {avatar === undefined && picked && <span className={styles.dot} aria-hidden="true" />}
            {icon !== undefined && <span className={styles.icon}>{icon}</span>}
            <span className={styles.label}>{label}</span>
        </>
    );

    const removeButton = onDelete !== undefined && (
        <BaseButton
            className={styles.delete}
            disabled={disabled}
            aria-label={deleteLabel}
            onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
                event.stopPropagation();
                onDelete(event);
            }}
        >
            <Icon name="close" size="sm" />
        </BaseButton>
    );

    if (onClick !== undefined && onDelete === undefined) {
        return (
            <BaseButton
                {...(elementProps as React.HTMLAttributes<HTMLButtonElement>)}
                {...look}
                ref={ref as React.Ref<HTMLButtonElement>}
                disabled={disabled}
                aria-pressed={selected === undefined ? undefined : selected}
                onClick={onClick}
                data-clickable=""
            >
                {content}
            </BaseButton>
        );
    }

    return (
        <span {...elementProps} {...look} ref={ref as React.Ref<HTMLSpanElement>}>
            {content}
            {removeButton}
        </span>
    );
});

Chip.displayName = "Chip";

export type StatusChipProps = Omit<ChipBaseProps, "variant" | "size" | "onClick" | "selected">;

/** A state of a record (lifecycle, order status): a small filled Chip, always with its word. */
export const StatusChip = React.forwardRef<HTMLElement, StatusChipProps>(function StatusChip(props, ref) {
    return <Chip {...props} ref={ref} size="small" variant="filled" />;
});

StatusChip.displayName = "StatusChip";
