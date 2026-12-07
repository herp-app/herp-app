import type { IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import React, { useEffect, useRef } from 'react';
import FieldReferenceDefault from './FieldReferenceDefault';
import { isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';

/**
 * @file Reference input widget that remembers the last picked value (local storage) and prefills it
 * for new records. Everything else, also the label override, is FieldReferenceDefault.
 */

const STORAGE_PREFIX = 'herp:sticky:';

interface IFieldReferenceValueStickyConfiguration extends IValues {
    storageKey?: string;
    /** Label override with pills of the referenced record (see FieldReferenceDefault). */
    template?: string;
    localFilter?: string;
}

function getStorageKey(field: IFieldReference, widget?: IFieldWidget<IFieldReferenceValueStickyConfiguration>): string {
    if (widget?.configuration?.storageKey) {
        return STORAGE_PREFIX + widget.configuration.storageKey;
    }
    return STORAGE_PREFIX + getHid(field._hid);
}

function FieldReferenceValueSticky(props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget<IFieldReferenceValueStickyConfiguration>>) {
    const { value, field, onChange, widget, updating, formConfiguration } = props;
    const didApplySticky = useRef(false);
    const storageKey = getStorageKey(field, widget);

    // On mount: if no value is set and we have a sticky value, prefill it
    useEffect(() => {
        // A saved record keeps its value, and a read-only field takes no remembered one.
        if (didApplySticky.current || updating || isFieldInputDisabled(field, formConfiguration)) return;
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
