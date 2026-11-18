import { NEW_TAB_HINT } from "../../app/tabs/newTabClick";
import { useT } from "../translation/Translation";
import styles from "./ActionTooltipTitle.module.css";

/**
 * @file Tooltip title of an action that opens a page: its label and, below it in a quieter caption,
 * the platform's shortcut to open it in a new tab (⌘-click on macOS, Ctrl-click elsewhere).
 */

type Props = {
    /** Already translated label; without one only the hint shows. */
    label?: string;
    /** Whether the action can open in a new tab; false shows the label alone. */
    newTab: boolean;
};

export default function ActionTooltipTitle({ label, newTab }: Props) {
    const t = useT();
    if (!newTab) return <>{label}</>;
    return <span className={styles.root}>
        {label && <span>{label}</span>}
        <span className={styles.hint}>{t(NEW_TAB_HINT)}</span>
    </span>;
}
