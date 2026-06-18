import type { IDataInputScope, IField } from "herp-types";
import React, { useState } from "react";
import { Box, styled } from "@mui/material";
import DataObjectIcon from '@mui/icons-material/DataObject';
import CreateIcon from '@mui/icons-material/Create';
import DataInput from "../../fields/dataInputField/DataInput";
import { useT } from "../../translation/Translation";
import { hasExpressions } from "herp-expressions";

const ToggleTab = styled('button')(({ theme }) => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 3,
    padding: '1px 6px',
    margin: 0,
    border: `1px solid ${theme.palette.divider}`,
    borderTop: 'none',
    borderRadius: '0 0 4px 4px',
    background: theme.palette.action.hover,
    color: theme.palette.text.secondary,
    fontSize: 10,
    lineHeight: '16px',
    cursor: 'pointer',
    opacity: 0.6,
    transition: 'opacity 150ms, background 150ms',
    '&:hover': {
        opacity: 1,
        background: theme.palette.action.selected,
    },
    '& svg': {
        fontSize: 12,
    },
}));

type DataInputWrapperProps = {
    field: IField;
    value: string | null;
    onChange: (value: unknown) => void;
    children: React.ReactNode;
    scope?: IDataInputScope;
    /** Custom Dynamic-mode content. When set, the toggle reveals this instead of
     *  the plain string DataInput — used for `multiple` fields to decompose into
     *  a per-item editor rather than one array-level pill input. */
    dynamicContent?: React.ReactNode;
};

export default function DataInputWrapper({ field, value, onChange, children, scope, dynamicContent }: DataInputWrapperProps) {
    const t = useT();
    const [dataInputMode, setDataInputMode] = useState(
        !!field.expressions || hasExpressions(String(value ?? ""))
    );

    return (
        <Box>
            {!dataInputMode && children}
            {dataInputMode && (dynamicContent !== undefined ? dynamicContent : (
                <DataInput
                    onChange={onChange}
                    value={value ?? ""}
                    acceptData={field}
                    label={t(field.label)}
                    helperText={field.description}
                    expressions={field.expressions}
                    scope={scope}
                />
            ))}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: '-8px', mr: 1.5 }}>
                <ToggleTab onClick={() => setDataInputMode(mode => !mode)}>
                    {dataInputMode
                        ? <><CreateIcon /> {t("Static")}</>
                        : <><DataObjectIcon /> {t("Dynamic")}</>
                    }
                </ToggleTab>
            </Box>
        </Box>
    );
}
