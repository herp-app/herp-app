import { InputAdornment, Typography, Card, CardContent, Box, FormHelperText } from '@mui/material';
import { IFieldsInputWidgetProps, IFieldWidget } from "../../IFields";
import T from '../../../translation/Translation';
import { IFieldDocument } from '../../types/IFieldDocuments';
import { IValues } from '../../../../app/IApp';
import React, { useEffect, useMemo, useRef } from 'react';
import { ILayoutEmbedded } from '../../../layout/ILayout';
import LayoutEmbedded from '../../../layout/LayoutEmbedded';
import { getHid } from '../../../../utils/helper';
import { getUntrackedObject } from 'react-tracked';
import { FieldPath } from '../../../menus/IMenu';
import _ from 'lodash';

type MessageDataChange = {id: string, type: "dataChange", values: [{value: IValues, path: FieldPath}], };
type MessageDataRequest = { id: string, type: "dataRequest"}

interface IFieldDocumentEmbeddedConfiguration extends IValues {
    hideLabel?: boolean;
    disableCard?: boolean;
    layoutEmbedded: ILayoutEmbedded | string;
}

type Props = IFieldsInputWidgetProps<{[key: string]: unknown}, IFieldDocument, IFieldWidget<IFieldDocumentEmbeddedConfiguration>>;


function FieldDocumentEmbedded (props: Props) {
    const { field, path, widget, onChange, value } = props;
    const layoutEmbeddedId = useMemo<string>(() => getHid(widget.configuration.layoutEmbedded), [widget.configuration.layoutEmbedded]);
    const iframe = useRef<HTMLIFrameElement>(null);

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    useEffect(() => {
        iframe.current?.contentWindow?.postMessage({id: layoutEmbeddedId, type: "data", values: getUntrackedObject(value)}, "*");
    }, [value, layoutEmbeddedId]);

    // Listen for events from
    useEffect(() => {
        const iFrameListener = (e: MessageEvent<MessageDataChange | MessageDataRequest>) => {
            if (e.source !== iframe.current?.contentWindow) {
                return; // Skip message from other iframes in this event listener
            }
            if (e.data.id !== layoutEmbeddedId) return;
            
            switch (e.data.type) {
                case "dataChange":
                    let documentValue = {};
                    for (const fieldValue of e.data.values) {
                        if (fieldValue) {
                            onChange(fieldValue.value, [...path, ...fieldValue.path]);
                            _.set(documentValue, fieldValue.path, fieldValue.value);
                        }
                    }
                    onChange(documentValue);
                    break;

                case "dataRequest":
                    iframe.current?.contentWindow?.postMessage({id: layoutEmbeddedId, type: "data", values: getUntrackedObject(value)}, "*");
                    break;
            }
            
        };

        if (typeof window.addEventListener != 'undefined') {
            window.addEventListener('message', iFrameListener, false);
        }

        return () => {
            window.removeEventListener('message', iFrameListener)
        }
    });

    // Default Card Wrapper
    let Wrapper = WrapperCard;

    if (widget?.configuration.disableCard) {
        Wrapper = WrapperBox;
    }

    return <Wrapper>
            {!widget?.configuration.hideLabel && <Typography><T>{field.label}</T></Typography>}
            {field.description && <FormHelperText sx={{ml: 0}}><T>{field.description}</T></FormHelperText>}
            <LayoutEmbedded ref={iframe} configurationId={layoutEmbeddedId} />
    </Wrapper>
}

export default FieldDocumentEmbedded;


    // Default Card Wrapper
const WrapperCard = (props: {children: React.ReactNode}) => <Card
        sx={{
            mb: 4.
        }}
        className="documentWrapper"
    >
    <CardContent>
        {props.children}
    </CardContent>
</Card>

const WrapperBox = (props: {children: React.ReactNode}) => <Box>{props.children}</Box>
