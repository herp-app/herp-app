import type { IEntity, IFieldsInputWidgetProps, IListResponse, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import { useCallback, useMemo, useRef, useState } from 'react';
import Form from '../../../../../components/forms/Form';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import useBundleDirectory from '../../../../../utils/useBundleDirectory';
import { unwrapList } from '../../../../../utils/bundleDirectory';
import generateTemporaryHid from '../../../../../utils/generateTemporaryHid';
import {
    entityHidsToReferences,
    normalizeReferences,
    referencesToEntityHids,
    sameReferences,
} from './referenceTargets';
import styles from './ReferenceTargetsChooser.module.css';

/**
 * @file Form-widget override for the `references` setting of a `referenceMultiple` field: which
 * entities the field may link to.
 *
 * The admin picks entities in a nested <Form> on a hard-coded schema (a list of `Entity`
 * references); the override converts the picked Entity hids to the content types the field
 * stores (`references: [{ type: 'Content__<bundle>__<entity>' }]`, see referenceTargets.ts) and
 * writes the whole list to the `references` path of the field-edit form, which regenerates the
 * per-entry states below it. An empty list is a valid choice and means "a record of any content
 * entity" — the helper text says so.
 *
 * Entries no known entity stands for are kept and listed below the picker, so editable data
 * never disappears through the editor. The bundle names come from the bundle directory. Its
 * column is a CSS module class (herp-ui, handover 10.10).
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

const ANY_ENTITY_HINT = 'Leave empty to allow a record of any entity. Pick entities to allow only their records.';

function ReferenceTargetsChooser(props: IFieldsInputWidgetProps<unknown>) {
    const { value, onChange } = props;
    const references = useMemo(() => normalizeReferences(value), [value]);

    const entitiesQuery = useConfiguration<IEntity[] | IListResponse<IEntity>>('/entities');
    const entities = useMemo(() => unwrapList(entitiesQuery.data), [entitiesQuery.data]);
    // The entities keep their bundle as a hid, the stored types carry the bundle name. The strict
    // lookup of the bundle directory gives the name and never a hid.
    const { ready: bundlesReady, strictNameOf } = useBundleDirectory();
    const loaded = entitiesQuery.data !== undefined && bundlesReady;

    const { unmatched } = useMemo(
        () => referencesToEntityHids(references, entities, strictNameOf),
        [references, entities, strictNameOf],
    );

    // Suppress the nested form's Save button — changes flow through onChange.
    const actionRef = useRef<FormActionRef>(null);

    const schema = useMemo<ISchema>(() => ({
        entities: {
            _hid: generateTemporaryHid('Field__multiple'),
            type: 'field',
            fieldType: 'multiple',
            bundle: BUNDLE,
            name: 'entities',
            label: 'Linkable entities',
            description: ANY_ENTITY_HINT,
            optional: true,
            items: {
                _hid: generateTemporaryHid('Field__reference'),
                type: 'field',
                fieldType: 'reference',
                bundle: BUNDLE,
                name: 'entity',
                label: 'Target entity',
                optional: true,
                reference: { type: 'Entity' },
            },
        } as unknown as ISchema[string],
    }), []);

    // The nested form seeds once (Form is values-initial-only): capture the picker's view of the
    // stored list the first time entities and bundles are both there, and keep it — later
    // round-trips through `value` must not re-seed what the admin is editing.
    const [initialValues, setInitialValues] = useState<IValues | undefined>(undefined);
    if (loaded && initialValues === undefined) {
        const { entityHids } = referencesToEntityHids(references, entities, strictNameOf);
        setInitialValues({ _hid: '', entities: entityHids });
    }

    const handleChange = useCallback((next: IValues) => {
        const picked = Array.isArray(next.entities) ? next.entities : [];
        const nextReferences = entityHidsToReferences(picked, entities, strictNameOf, references);
        if (sameReferences(nextReferences, references)) return;
        onChange(nextReferences);
    }, [entities, strictNameOf, references, onChange]);

    if (!initialValues) {
        // A failed bundle list shows in the system log, and a forbidden one makes the directory
        // ready without names. So only the entities can fail here.
        if (entitiesQuery.isError) {
            return (
                <Text variant="caption" color="error">
                    <T>The entities could not be loaded.</T>
                </Text>
            );
        }
        return (
            <Text variant="caption" color="muted">
                <T>Loading entities…</T>
            </Text>
        );
    }

    return (
        <div className={styles.chooser}>
            <Form
                hid="referenceTargetsChooser"
                name="referenceTargetsChooser"
                schema={schema}
                values={initialValues}
                onChange={handleChange}
                actionRef={actionRef}
                // Editor-internal — must not publish its values into the data context.
                publishContext={false}
            />
            {unmatched.length > 0 && (
                <Text variant="caption" color="muted">
                    <T replace={{ $types$: unmatched.map((reference) => reference.type).join(', ') }}>
                        {'Also allowed, no matching entity found (kept as stored): $types$'}
                    </T>
                </Text>
            )}
        </div>
    );
}

export default ReferenceTargetsChooser;
