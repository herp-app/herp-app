import type { FocusEvent, ReactNode } from "react";
import styles from "./OutlinedFieldset.module.css";

interface IOutlinedFieldsetProps {
    id?: string;
    /** Legend text/node, shown above the content; none, no label. */
    label?: ReactNode;
    required?: boolean;
    error?: boolean;
    /**
     * `field` (default): one value with a richer body (an asset, a reference picker), labelled like
     * an input. `group`: several entries or inner fields (lists, variation values, key/value, blocks),
     * a heading above its content, set apart from the inner fields' labels.
     */
    variant?: "field" | "group";
    onFocus?: (event: FocusEvent<HTMLElement>) => void;
    onBlur?: (event: FocusEvent<HTMLElement>) => void;
    children: ReactNode;
}

/**
 * @file The group around a composite input widget (asset, reference, multiple, key/value, …): a
 * native fieldset with no frame of its own (look & feel check, designer 2026-11-17). A `field` reads
 * like every other input (legend in the 12px muted label style, " *" when required); a `group` gets
 * a heading in the strong body style and more space above, so its inner field labels stay apart
 * from it. Both keep space above, and turn the error colour when
 * invalid. The name stays from the former outlined MUI frame.
 */
export default function OutlinedFieldset(props: IOutlinedFieldsetProps) {
    const { id, label, required, error, variant = "field", onFocus, onBlur, children } = props;

    return <fieldset
        id={id}
        className={styles.root}
        data-variant={variant}
        data-invalid={error ? "" : undefined}
        aria-invalid={error ? true : undefined}
        onFocus={onFocus}
        onBlur={onBlur}
    >
        {label ? <legend className={styles.legend}>
            {label}
            {required && <span aria-hidden="true">{" *"}</span>}
        </legend> : null}
        <div className={styles.body}>{children}</div>
    </fieldset>;
}
