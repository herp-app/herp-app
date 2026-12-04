import type { ReactElement, ReactNode } from 'react';
import { Button, Icon, IconButton, Text, Tooltip } from 'herp-ui';
import { useT } from '../../../../../components/translation/Translation';
import styles from './DesignerToolbar.module.css';

/**
 * @file The header toolbar of every designer on herp-ui (handover 10.10): a row of icon buttons
 * (`DesignerToolButton`: a tooltip names it, an `active` toggle is tinted and pressed), the undo /
 * redo pair (`DesignerHistoryButtons`) and the save button (`DesignerSaveButton`, the count of
 * pending changes beside its label). The order is the same in every designer: choose layout,
 * page-area preview, advanced mode, undo / redo, save.
 */

export function DesignerToolbar({ children }: { children: ReactNode }): ReactElement {
    return <div className={styles.toolbar}>{children}</div>;
}

type ToolButtonProps = {
    /** Material Icons ligature, e.g. `tune`. */
    icon: string;
    /** Name and tooltip, already translated. */
    label: string;
    onClick: () => void;
    /** A toggle: tinted and `aria-pressed` while on. Leave out for a plain action. */
    active?: boolean;
    disabled?: boolean;
};

/** One icon button of the toolbar. */
export function DesignerToolButton({ icon, label, onClick, active, disabled = false }: ToolButtonProps): ReactElement {
    return (
        <Tooltip title={label}>
            <IconButton
                size="small"
                aria-label={label}
                aria-pressed={active === undefined ? undefined : active}
                color={active ? 'primary' : 'default'}
                disabled={disabled}
                onClick={onClick}
            >
                <Icon name={icon} size="md" />
            </IconButton>
        </Tooltip>
    );
}

type SaveButtonProps = {
    onClick: () => void;
    disabled?: boolean;
    /** Pending changes; shown beside the label when more than none. */
    count?: number;
};

/** The designer's save button: filled, its count of pending changes beside the label. */
export function DesignerSaveButton({ onClick, disabled = false, count }: SaveButtonProps): ReactElement {
    const t = useT();
    return (
        <Button
            size="small"
            variant="contained"
            startIcon={<Icon name="save" size="md" />}
            disabled={disabled}
            onClick={onClick}
            className={styles.save}
        >
            {t('Save')}
            {count !== undefined && count > 0 && <Text component="span" variant="caption" className={styles.count}>({count})</Text>}
        </Button>
    );
}
