import { Typography } from '@mui/material';
import { Skeleton } from '@mui/material';
import { useMemo } from 'react';
import { IValues } from '../../../../app/IApp';
import { getHid, getLabel } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import T from '../../../translation/Translation';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldReference } from '../../types/IFieldReference';

interface IFieldReferenceDefaultWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    labelField?: string;
    variant?: FieldDisplayVariant;
}

function FieldReferenceDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : "default";
    
    let contentUrl = undefined; 
    if (field.reference.type.startsWith("Content__") && value) {
        const referenceType = field.reference.type.split("__");
        contentUrl = referenceType[0] === "Content"  && referenceType.length === 3 ? `/content/${referenceType[1]}/${referenceType[2]}/${getHid(value)}` : undefined;
    }
    if (field.reference.type.startsWith("Entity") && value) {
        contentUrl = `/entities/${getHid(value)}`;
    }
    if (field.reference.type.startsWith("Bundle") && value) {
        contentUrl = `/bundles/${getHid(value)}`;
    }


    const {data: content, isLoading} = useConfiguration<IValues>(contentUrl, {staleTime: 1000 * 60 * 5});

    const referenceLabel = useMemo(() => {
        const item = content;
        if (!item) {
            return "Please set label";
        }
        return getLabel(item, widget?.configuration?.labelField);
    }, [content, widget?.configuration?.labelField]);

    if (!value) {
        return null;
    }

    if (isLoading) {
        return <Skeleton variant="circular" width={40} height={40}/>;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldReferenceDefault " />
        <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><strong><T>{field.label}</T>: </strong></>}
            {String(referenceLabel)}
        </Typography>
    </div>;
}

export default FieldReferenceDefault;