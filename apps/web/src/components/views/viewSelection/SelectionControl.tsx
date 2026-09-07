import { Checkbox } from "@mui/material";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import RadioButtonCheckedIcon from "@mui/icons-material/RadioButtonChecked";

type Props = {
    checked: boolean;
    /** Single mode: the control is rendered with radio icons. */
    single?: boolean;
    disabled?: boolean;
    indeterminate?: boolean;
    onChange: () => void;
    ariaLabel?: string;
};

/**
 * The one selection control of every view type — a checkbox that turns into
 * a radio (icon swap only) in single mode. Clicks never bubble to the row or
 * card, whose own click may toggle the same selection.
 */
export default function SelectionControl({ checked, single, disabled, indeterminate, onChange, ariaLabel }: Props) {
    return <Checkbox
        color="primary"
        size="small"
        checked={checked}
        indeterminate={!single && indeterminate}
        disabled={disabled}
        icon={single ? <RadioButtonUncheckedIcon /> : undefined}
        checkedIcon={single ? <RadioButtonCheckedIcon /> : undefined}
        onClick={(e) => e.stopPropagation()}
        onChange={() => onChange()}
        inputProps={{ "aria-label": ariaLabel ?? "select entry" }}
        sx={{ p: 0.5 }}
    />;
}
