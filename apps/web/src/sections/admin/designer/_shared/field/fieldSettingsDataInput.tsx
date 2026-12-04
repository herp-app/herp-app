import type { ContextContract } from 'herp-context';
import type { FieldPath } from 'herp-types';
import type { ReactElement } from 'react';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import { contentValues, currentTenant, currentUser, formValues, record } from 'herp-context';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { DataContextProvider } from '../../../../../app/dataContext/DataContext';
import { EntityFieldsPublisher } from '../../../../../app/dataContext/EntityFieldsPublisher';
import { useLayoutEntity } from '../layout/LayoutEntityContext';

/**
 * @file The settings of a field that take pills, and the record their picker offers.
 *
 * - Prefix and suffix (only the form designer shows them): context pills of the current user and
 *   tenant and of the record as formValues and, through the alias, as contentValues.
 * - The format of a serial field: the pill types the field type allows (index, date, generate, …).
 *   Its context pills read the record being created as `record`, the only key the server resolves
 *   in a format (FieldSerial).
 *
 * The record is the live entity fields the designer gives through LayoutEntityProvider. It is not
 * read from the data context of the designer, because the forms of the sidebar publish their own
 * `formValues` there and clear it when they close. Each of these rows gets a scope of its own with
 * that record and the fields of referenced entities, so a pill can show e.g. the code of the article
 * a variant references (`contentValues:/article/code`). Only the row is in it, so no other form of
 * the field settings can clear it.
 */

/** The context keys a prefix or suffix has where the field is shown. */
export const AFFIX_CONTEXT: ContextContract[] = [currentUser, currentTenant, contentValues, formValues];

/** The context key the format of a serial field can read. */
const SERIAL_FORMAT_CONTEXT: ContextContract[] = [record];

/** Prefix and suffix take context pills, the format takes the pills of its field type. No other setting takes pills. */
export const FIELD_SETTINGS_DATA_INPUT: NonNullable<IFormOverrides['dataInputByPath']> = [
    [/^options\.(prefix|suffix)$/, { allowDataInput: true, scope: { pillTypes: ['context'] }, scopeMerge: 'replace' }],
    [/^format$/, { allowDataInput: true }],
];

/** Gives the rows with pills (the options with prefix and suffix, the format) the record and their context keys. */
export function wrapPillSettings({ children, path, fieldType }: { children: ReactElement; path: FieldPath; fieldType?: string }): ReactElement {
    const joined = path.join('.');
    if (joined === 'options') return <RecordScope provides={AFFIX_CONTEXT} as={formValues}>{children}</RecordScope>;
    if (joined === 'format' && fieldType === 'serial') return <RecordScope provides={SERIAL_FORMAT_CONTEXT} as={record}>{children}</RecordScope>;
    return children;
}

/**
 * A scope of its own for one row of the settings. It publishes the record of the designer, with its
 * reference fields expanded, under the key `as` and lets the picker offer only `provides`.
 */
function RecordScope({ children, provides, as }: { children: ReactElement; provides: ContextContract[]; as: ContextContract }): ReactElement {
    const { fields } = useLayoutEntity();
    return (
        <ConfigContext provides={provides}>
            <DataContextProvider contextName="fieldSettingsRecord">
                <EntityFieldsPublisher fields={fields} contract={as} />
                {children}
            </DataContextProvider>
        </ConfigContext>
    );
}
