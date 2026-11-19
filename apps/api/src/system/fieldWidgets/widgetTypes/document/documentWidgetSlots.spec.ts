import Schema from '../../../schemas/Schema.js';
import type { ISchema } from '../../../schemas/ISchema.js';
import type { IValues } from '../../../fields/BaseCollection.js';
import InputDocumentDefault from './InputDocumentDefault.js';
import DisplayDocumentDefault from './DisplayDocumentDefault.js';

/**
 * @file Spec that the slots of a document widget's layout keep every per-placement override, as the
 * `layouts` slots of forms and displays do: widget, read widget, label placement and visibility
 * condition. Without them in the configuration schema, a save dropped them silently.
 */

const SLOT = {
    slotId: 'main',
    element: { field: { fieldReference: 'Field__string.6afe9fd3284639ff10f01874' } },
    widget: 'FieldWidget.6afe9fd355ab57202a2aca9f',
    displayWidget: 'FieldWidget.6afe9fd3493c885c2a60c850',
    labelPlacement: 'left',
    condition: { filter: '{"filters":{}}', source: 'content' },
};

/** The configuration as the widget instance's schema builds it (see FieldWidgetSchema). */
function built(configurationSchema: ISchema | undefined): IValues {
    const schema = new Schema('FieldWidgetConfiguration', { generateHid: false }).setPath(['configuration']).load(configurationSchema ?? {});
    return schema.build({ layout: { layout: 'Layout.6afe9fd4af3ce0a64d21d3e8', slots: [SLOT] } } as IValues).values;
}

describe('document widget layout slots', () => {
    it.each([
        ['input', InputDocumentDefault.configurationSchema],
        ['display', DisplayDocumentDefault.configurationSchema],
    ])('the %s widget keeps every override of a slot', (_kind, configurationSchema) => {
        const slot = (built(configurationSchema).layout as { slots: Array<Record<string, unknown>> }).slots[0];
        expect(String(slot.displayWidget)).toBe(SLOT.displayWidget);
        expect(slot.labelPlacement).toBe('left');
        expect(slot.condition).toEqual(SLOT.condition);
        expect(String(slot.widget)).toBe(SLOT.widget);
    });
});
