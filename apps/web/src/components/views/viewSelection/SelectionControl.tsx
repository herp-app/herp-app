import { Checkbox } from "herp-ui";
import { useT } from "../../translation/Translation";

/**
 * @file The one selection control of every view type: a herp-ui Checkbox that takes the round
 * single-choice look in single mode (it stays a checkbox). Clicks never bubble to the row or card,
 * whose own click may toggle the same selection.
 */

type Props = {
    checked: boolean;
    /** Single mode: the round look of a single choice. */
    single?: boolean;
    disabled?: boolean;
    indeterminate?: boolean;
    onChange: () => void;
    ariaLabel?: string;
};

export default function SelectionControl({ checked, single, disabled, indeterminate, onChange, ariaLabel }: Props) {
    const t = useT();
    return <Checkbox
        checked={checked}
        indeterminate={!single && indeterminate}
        shape={single ? "round" : "square"}
        disabled={disabled}
        onClick={(e) => e.stopPropagation()}
        onCheckedChange={() => onChange()}
        aria-label={t(ariaLabel ?? "select entry")}
    />;
}
