import { Typography } from '@mui/material';
import { Skeleton } from '@mui/material';
import { useMemo } from 'react';
import { useEffect, useState } from 'react';
import { IValues } from '../../../../app/IApp';
import { getHid, getLabel } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useContentById from '../../../../utils/useContentById';
import T from '../../../translation/Translation';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldReference } from '../../types/IFieldReference';

interface IFieldReferenceDefaultWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    labelField?: string;
    variant?: FieldDisplayVariant;
}

function FieldReferenceBackwardsDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [reference, setReference] = useState<IValues | undefined >(typeof value === "string" ? undefined : value);
    const variant = widget?.configuration?.variant ? widget.configuration.variant : "default";
    const {data: content} = useContentById(value && typeof value === "string" ? getHid(value) : undefined, undefined, {staleTime: 1000 * 60 * 5});
    
    useEffect(() => {
        if (typeof value !== "string" && value !== reference) {
            setReference(value);
        } 
    }, [value, setReference, reference]);

    // Reset reference when content is changed
    useEffect(() => {
        if (content && content !== reference) setReference(content);
    }, [content, setReference, reference]);

    const referenceLabel = useMemo(() => {
        const item = reference;
        if (!item) {
            return "Please set label";
        }
        return getLabel(item, widget?.configuration?.labelField);
    }, [reference, widget?.configuration?.labelField]);

    if (!value) {
        return null;
    }

    if (!reference) {
        return <Skeleton variant="circular" width={40} height={40}/>;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldReferenceDefault " />
        <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><T>{field.label}</T>: </>}
            {String(referenceLabel)}
        </Typography>
    </div>;
}

export default FieldReferenceBackwardsDefault;