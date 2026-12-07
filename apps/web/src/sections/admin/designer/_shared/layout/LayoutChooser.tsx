import type { ILayout } from 'herp-types';
import { Text } from "herp-ui";
import T, { useT } from '../../../../../components/translation/Translation';
import { Modal } from '../../../../../app/modal/Modal';
import { MiniRegion } from '../../layouts/LayoutsListView';
import styles from './LayoutChooser.module.css';

/**
 * Modal layout picker — shows existing templates plus a "Custom Layout"
 * option that lets the user keep editing the form's own layout.
 *
 * The chooser only signals selection; persistence (form:update push) is the
 * caller's responsibility — see FormDesignerInner.
 *
 * @file The layout chooser dialog of the designers: one tile per template (a miniature and its
 * name) and the custom layout tile, as native buttons styled by a CSS module (handover 10.10).
 */
export default function LayoutChooser({
    open, onClose, templates, currentTemplateHid, onSelectTemplate, onSelectCustom,
}: {
    open: boolean;
    onClose: () => void;
    templates: ILayout[];
    /** Hid of the currently active template (if any) — used to highlight. */
    currentTemplateHid?: string;
    onSelectTemplate: (template: ILayout) => void;
    onSelectCustom: () => void;
}) {
    const t = useT();
    return (
        <Modal open={open} label={t('Configure your Layout')} size="md" onApply={onClose} onClose={onClose}>
            <div className={styles.body}>
                <div className={styles.grid}>
                    {templates.map((template) => {
                        const tHid = String(template._hid);
                        const isActive = currentTemplateHid === tHid;
                        return (
                            <button
                                key={tHid}
                                type="button"
                                className={styles.tile}
                                data-active={isActive ? '' : undefined}
                                aria-pressed={isActive}
                                onClick={() => { onSelectTemplate(template); onClose(); }}
                            >
                                <span className={styles.preview}>
                                    <MiniRegion region={template.root} />
                                </span>
                                <Text variant="subtitle2" noWrap>{template.label}</Text>
                            </button>
                        );
                    })}

                    {/* Custom layout option */}
                    <button
                        type="button"
                        className={styles.tile}
                        data-active={!currentTemplateHid ? '' : undefined}
                        aria-pressed={!currentTemplateHid}
                        onClick={() => { onSelectCustom(); onClose(); }}
                    >
                        <span className={`${styles.preview} ${styles.previewCustom}`}>
                            <Text variant="caption" color="disabled">
                                <T>use Form Designer</T>
                            </Text>
                        </span>
                        <Text variant="subtitle2" noWrap><T>Custom Layout</T></Text>
                    </button>
                </div>
            </div>
        </Modal>
    );
}
