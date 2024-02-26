import { Skeleton } from '@mui/material';
import { useEffect, useState } from 'react';
import { IValues } from '../../../../app/IApp';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import useContentById from '../../../../utils/useContentById';
import { useDisplayState } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import { IDisplay } from '../../../displays/IDisplay';
import { IEntity } from '../../../forms/IForm';
import T from '../../../translation/Translation';
import { IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { ISchema } from '../../ISchema';
import { IFieldReference } from '../../types/IFieldReference';

interface IFieldReferenceDisplayWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    display?: IDisplay;
}

function FieldReferenceContent(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [reference, setReference] = useState<IValues | undefined >(typeof value === "string" ? undefined : value);
    // const variant = widget?.configuration.variant ? widget.configuration.variant : "default";
    const [, bundle, entityName] = field.reference.type.split("__");
    const { data: entity} = useConfiguration<IEntity>(`/entities/${bundle}/${entityName}`);
    const {data: content} = useContentById(value && typeof value === "string" ? getHid(value) : undefined, undefined, {staleTime: 1000 * 60 * 5});
    const { layouts } = useDisplayState();

    // Reset reference when value changes from outside but is populated
    useEffect(() => {
        if (value && typeof value !== "string" && value !== reference) setReference(value);
    }, [value, setReference, reference]);

    // Reset reference when content is changed
    useEffect(() => {
        if (content && content !== reference) setReference(content);
    }, [content, setReference, reference]);

    if (!value) {
        return null;
    }

    if (!entity || !reference) {
        return <Skeleton width="100%" height={140}/>;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldReferenceContent " />
        {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><T>{field.label}</T>: </>}
        <DisplayFieldsLayer schema={entity.fields as ISchema} values={reference} layouts={layouts} layoutElementId={field._hid} />
    </div>;
}

export default FieldReferenceContent;