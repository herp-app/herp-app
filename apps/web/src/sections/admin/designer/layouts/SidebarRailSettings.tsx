import type { ILayoutSidebarRail, ILayoutSidebarRailSection, ISchema, IValues } from 'herp-types';
import { defaultSidebarRail } from 'herp-types';
import { freeSidebarRailSectionId } from 'herp-types/utils';
import type { ReactElement } from 'react';
import { useMemo, useRef } from 'react';
import _ from 'lodash';
import { Text } from 'herp-ui';
import Form from '../../../../components/forms/Form';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import useFormResync from '../../../../components/forms/useFormResync';
import { useLayoutDesignerDispatch, useLayoutDesignerState } from './LayoutDesignerContext';
import styles from './SidebarRailSettings.module.css';

/**
 * @file Settings of the layout's sidebar rail in the designers: the switch that shows the rail and
 * its sections (label, icon, slot id), as a <Form> built from the api's schema
 * (`/layouts/element-schemas` → `sidebarRail`). Switching the rail on for the first time gives it
 * the activity section, so every page starts with the same rail; a new section gets a free slot id
 * by itself. Switching the rail off keeps its sections and what is placed in them. The form is
 * filled again when the rail changes from outside it (the activity section added, a new id, an
 * undo or redo), so it never sends a stale rail back.
 */

/** The rail as the form shows it: whether it is on, and its sections. */
interface IRailShown {
    enabled: boolean;
    sections: ILayoutSidebarRailSection[];
}

/** The sections as the form sent them, as stored sections: label and id set, an empty icon left out. */
function toSections(value: unknown): ILayoutSidebarRailSection[] {
    if (!Array.isArray(value)) return [];
    return value
        .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
        .map((item) => ({
            id: typeof item.id === 'string' ? item.id.trim() : '',
            label: typeof item.label === 'string' ? item.label : '',
            ...(typeof item.icon === 'string' && item.icon !== '' ? { icon: item.icon } : {}),
        }));
}

export default function SidebarRailSettings(): ReactElement | null {
    const { root, sidebarRail } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);
    const { data: elementSchemas } = useConfiguration<{ sidebarRail?: ISchema }>('/layouts/element-schemas');

    const values = useMemo<IValues>(() => ({
        _hid: '__SidebarRailSettings__' as unknown as IValues['_hid'],
        enabled: sidebarRail?.enabled === true,
        sections: (sidebarRail?.sections ?? []).map((section) => ({ ...section })),
    } as unknown as IValues), [sidebarRail]);
    const railShown = useMemo<IRailShown>(() => ({
        enabled: sidebarRail?.enabled === true,
        sections: toSections(sidebarRail?.sections),
    }), [sidebarRail]);
    const { resetSignal, formSent } = useFormResync(railShown);

    if (!elementSchemas?.sidebarRail) return null;

    return (
        <div className={styles.root}>
            <Text variant="caption" color="muted" component="div" className={styles.caption}><T>Sidebar rail</T></Text>
            <Form
                hid="sidebarRailSettings"
                name="sidebarRailSettings"
                schema={elementSchemas.sidebarRail}
                values={values}
                resetSignal={resetSignal}
                actionRef={actionRef}
                publishContext={false}
                onChange={(next) => {
                    const enabled = next.enabled === true;
                    formSent({ enabled, sections: toSections(next.sections) });
                    // Switched on for the first time: the rail every page starts with.
                    if (enabled && !sidebarRail) {
                        const initial = defaultSidebarRail();
                        const [activity] = initial.sections ?? [];
                        dispatch({
                            type: 'SIDEBAR_RAIL_UPDATE',
                            sidebarRail: activity
                                ? { enabled: true, sections: [{ ...activity, id: freeSidebarRailSectionId(root, undefined, activity.id) }] }
                                : initial,
                        });
                        return;
                    }
                    // A section without an id (just added) gets a free one.
                    const sections: ILayoutSidebarRailSection[] = [];
                    for (const section of toSections(next.sections)) {
                        const rail: ILayoutSidebarRail = { sections };
                        sections.push(section.id !== '' ? section : { ...section, id: freeSidebarRailSectionId(root, rail) });
                    }
                    // Nothing changed (the form reports its first values too): no history entry.
                    const unchanged = (sidebarRail?.enabled === true) === enabled
                        && _.isEqual(sidebarRail?.sections ?? [], sections);
                    if (unchanged) return;
                    dispatch({ type: 'SIDEBAR_RAIL_UPDATE', sidebarRail: { enabled, sections } });
                }}
            />
        </div>
    );
}
