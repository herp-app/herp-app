import type { DisplayLabelMode, IDisplay, IEntity, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { Skeleton } from '@mui/material';
import { useEffect, useState } from 'react';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import useContentById from '../../../../utils/useContentById';
import { useAtomValue } from 'jotai';
import { displayStateAtom } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldReferenceDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    display?: IDisplay;
}

function FieldReferenceContent(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [reference, setReference] = useState<IValues | undefined>(typeof value === 'string' ? undefined : value);
    const [, bundle, entityName] = field.reference.type.split('__');
    const { data: entity } = useConfiguration<IEntity>(`/entities/${bundle}/${entityName}`);
    const { data: content } = useContentById(value && typeof value === 'string' ? getHid(value) : undefined, undefined, { staleTime: 1000 * 60 * 5 });
    const { layouts } = useAtomValue(displayStateAtom);
    const labelMode = resolveDisplayLabel(widget, display);

    useEffect(() => {
        if (value && typeof value !== 'string' && value !== reference) setReference(value);
    }, [value, setReference, reference]);

    useEffect(() => {
        if (content && content !== reference) setReference(content);
    }, [content, setReference, reference]);

    const hasValue = !!value;

    if (hasValue && (!entity || !reference)) {
        return <Skeleton width="100%" height={140} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceContent " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && entity && reference && (
                    <DisplayFieldsLayer
                        schema={entity.fields as ISchema}
                        values={reference}
                        layouts={layouts}
                        layoutElementId={field._hid}
                    />
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceContent;
