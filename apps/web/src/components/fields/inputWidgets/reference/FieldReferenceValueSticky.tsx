import type { IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import React, { useEffect, useRef } from 'react';
import FieldReferenceDefault from './FieldReferenceDefault';

const STORAGE_PREFIX = 'herp:sticky:';

interface IFieldReferenceValueStickyConfiguration extends IValues {
    storageKey?: string;
    labelField?: string;
    localFilter?: string;
}

function getStorageKey(field: IFieldReference, widget?: IFieldWidget<IFieldReferenceValueStickyConfiguration>): string {
    if (widget?.configuration?.storageKey) {
        return STORAGE_PREFIX + widget.configuration.storageKey;
    }
    return STORAGE_PREFIX + field._hid.toString();
}

function FieldReferenceValueSticky(props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget<IFieldReferenceValueStickyConfiguration>>) {
    const { value, field, onChange, widget, updating } = props;
    const didApplySticky = useRef(false);
    const storageKey = getStorageKey(field, widget);

    // On mount: if no value is set and we have a sticky value, prefill it
    useEffect(() => {
        if (didApplySticky.current || updating) return;
        didApplySticky.current = true;

        if (value) return;

        const stored = localStorage.getItem(storageKey);
        if (stored) {
            onChange(stored);
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // On value change: persist to localStorage
    useEffect(() => {
        if (value) {
            localStorage.setItem(storageKey, value);
        }
    }, [value, storageKey]);

    return <FieldReferenceDefault {...props} />;
}

export default FieldReferenceValueSticky;
