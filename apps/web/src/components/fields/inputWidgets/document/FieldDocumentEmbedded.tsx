import type { FieldPath, IFieldDocument, IFieldsInputWidgetProps, IFieldWidget, ILayoutEmbedded, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { InputAdornment, Card, CardContent, Box, FormHelperText } from '@mui/material';
import T from '../../../translation/Translation';
import React, { useEffect, useMemo, useRef } from 'react';
import LayoutEmbedded from '../../../layout/LayoutEmbedded';
import { getHid } from '../../../../utils/helper';
import _ from 'lodash';
import { isFieldInputDisabled } from '../../FieldUtils';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Input widget of a document field that edits its values in an embedded page. The prefix and
 * suffix may hold context pills: useFieldAffixes resolves them.
 */

type MessageDataChange = {id: string, type: "dataChange", values: [{value: IValues, path: FieldPath}], };
type MessageDataRequest = { id: string, type: "dataRequest"}

interface IFieldDocumentEmbeddedConfiguration extends IValues {
    hideLabel?: boolean;
    disableCard?: boolean;
    layoutEmbedded: ILayoutEmbedded | string;
}

type Props = IFieldsInputWidgetProps<{[key: string]: unknown}, IFieldDocument, IFieldWidget<IFieldDocumentEmbeddedConfiguration>>;


function FieldDocumentEmbedded (props: Props) {
    const { field, path, widget, onChange, value, formConfiguration } = props;
    // The embedded page cannot be switched off; what it reports for a read-only document is ignored.
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const layoutEmbeddedId = useMemo<string>(() => getHid(widget.configuration.layoutEmbedded), [widget.configuration.layoutEmbedded]);
    const iframe = useRef<HTMLIFrameElement>(null);

    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    useEffect(() => {
        iframe.current?.contentWindow?.postMessage({id: layoutEmbeddedId, type: "data", values: value}, "*");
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
                    if (disabled) break;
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
                    iframe.current?.contentWindow?.postMessage({id: layoutEmbeddedId, type: "data", values: value}, "*");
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

    if (widget?.configuration?.disableCard) {
        Wrapper = WrapperBox;
    }

    return <Wrapper>
            {!widget?.configuration?.hideLabel && <Text><T>{field.label}</T></Text>}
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
