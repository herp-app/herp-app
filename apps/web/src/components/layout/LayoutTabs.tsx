import type { ILayoutTabsData } from 'herp-types';
import React, { useEffect, useState } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { LayoutTabsRaw } from '../layout/components/LayoutTabs';
import { useAtomValue, useSetAtom } from 'jotai';
import { FormLayoutFormInfoProvider, layoutFormInfoAtom, addPathAtom } from './LayoutFormInfoContext';
import { useFormState } from '../forms/formContext/FormContext';
import LayoutRegion from './LayoutRegion';

type Props = {
    data: ILayoutTabsData;
    slotMap: Map<string, React.ReactNode>;
};

export default function LayoutTabs({ data, slotMap }: Props) {
    const parentAddPath = useSetAtom(addPathAtom);
    const untrackedData = getUntrackedObject(data) ?? data;
    const tabs = untrackedData.props.tabs;
    const [tabButtons, setTabButtons] = useState(() =>
        tabs.map(tab => ({ label: tab.label, errors: 0 }))
    );

    return (
        <LayoutTabsRaw
            label={untrackedData.id}
            tabButtons={tabButtons}
            tabPanels={tabs.map((tab, index) => ({
                label: tab.label,
                children: (
                    <FormLayoutFormInfoProvider onDispatch={(action) => {
                        if (action.type === "ADD_PATH") setTimeout(() => parentAddPath(action.pathId), 10);
                    }}>
                        <ErrorCounter onChange={(errorNumber) => {
                            setTabButtons(buttons => {
                                if (!buttons[index]) return buttons;
                                const newButtons = [...buttons];
                                newButtons[index] = { ...newButtons[index], errors: errorNumber };
                                return newButtons;
                            });
                        }} />
                        <LayoutRegion region={tab.region} slotMap={slotMap} />
                    </FormLayoutFormInfoProvider>
                ),
            }))}
        />
    );
}

function ErrorCounter(props: { onChange: (number: number) => void }) {
    const { childrenFieldPath } = useAtomValue(layoutFormInfoAtom);
    const formState = useFormState();
    const [errors, setErrors] = useState(-1);

    useEffect(() => {
        const renderedFields = getUntrackedObject(formState)?.renderedFields;
        let newErrors = 0;
        if (renderedFields) {
            for (const path of childrenFieldPath) {
                if (renderedFields[path] && renderedFields[path].error && !renderedFields[path].excluded) {
                    newErrors++;
                }
            }
        }

        if (newErrors === errors) {
            return;
        }

        setErrors(newErrors);
        props.onChange(newErrors);
    }, [formState, childrenFieldPath, props, errors]);

    return <></>;
}
