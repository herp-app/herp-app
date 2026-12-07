import type { IValues, IView } from 'herp-types';
import { Select } from "herp-ui";
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import DisplayChooser from '../../displays/DisplayChooser';
import panel from '../../_shared/panel/DesignerPanel.module.css';

/** @file The kanban view's card display and sidebar edit form (herp-ui, handover 10.10). */

interface PickableResource { _hid: IValues['_hid']; label?: string; name?: string; bundle?: unknown; entity?: unknown }

/**
 * Card display + sidebar-edit-form pickers for the kanban view. Lives
 * in its own fieldset next to "Columns" — both bindings shape how a
 * card is rendered and edited, separate concern from the column list.
 */
export function KanbanBindingsEditor({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const kanban = view.viewType?.kanban;
    const entityHid = getHid(view.entity?._hid);
    const entityBundle = getHid(view.entity?.bundle as never) || (view.bundle as string | undefined);
    const formsEndpoint = entityHid
        ? `/forms?filter={"_hid": "", "fields": {"entity": {"$eq": "${entityHid}"}}}`
        : undefined;
    const { data: formsResp } = useConfiguration<{ data: PickableResource[] }>(formsEndpoint);

    if (!kanban) return null;

    const editFormHid = getHid(kanban.editForm) || undefined;

    const setBinding = <K extends 'cardDisplay' | 'editForm'>(key: K, hid: string) => {
        onViewTypeChange({
            ...view.viewType,
            kanban: {
                ...kanban,
                [key]: hid as unknown as typeof kanban[K],
            },
        });
    };

    return (
        <div className={panel.columnWide}>
            <DisplayChooser
                value={kanban.cardDisplay as never}
                onChange={(hid) => setBinding('cardDisplay', hid)}
                entityHid={entityHid || undefined}
                bundle={entityBundle}
                label={<T>Card display</T>}
                helperText={<T>The display rendered on each card in the board.</T>}
            />
            <Select
                size="small"
                label={<T>Sidebar edit form</T>}
                placeholder={<T>Pick a form…</T>}
                options={(formsResp?.data ?? []).map((f) => ({
                    value: String(f._hid),
                    label: f.label || f.name || String(f._hid),
                }))}
                value={editFormHid ?? null}
                onValueChange={(next) => setBinding('editForm', next ?? '')}
                helperText={<T>The form that opens in the right sidebar when a card is clicked.</T>}
            />
        </div>
    );
}
