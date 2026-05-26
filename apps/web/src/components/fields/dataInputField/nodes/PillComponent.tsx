import type { ExpressionType } from "herp-expressions";
import { Box, Tooltip, styled } from '@mui/material';
import { useState } from "react";
import SettingsIcon from '@mui/icons-material/Settings';
import pillConfig from "../pillConfig";

export type PillParams = Record<string, string | number>;

export type PillParamDef = {
    key: string;
    tooltip: string;
    type: 'text' | 'number' | 'select';
    placeholder?: string;
    min?: number;
    max?: number;
    options?: Array<{ label: string; value: string }>;
    /** approximate character width for text/number inputs */
    width?: number;
};

const InlineInput = styled('input')({
    background: 'rgba(255,255,255,0.2)',
    border: 'none',
    borderRadius: 3,
    color: 'inherit',
    fontFamily: 'inherit',
    fontSize: 'inherit',
    lineHeight: 'inherit',
    padding: '0 3px',
    outline: 'none',
    '&:focus': {
        background: 'rgba(255,255,255,0.35)',
    },
    '&::placeholder': {
        color: 'rgba(255,255,255,0.6)',
    },
});

const InlineSelect = styled('select')({
    background: 'rgba(255,255,255,0.2)',
    border: 'none',
    borderRadius: 3,
    color: 'inherit',
    fontFamily: 'inherit',
    fontSize: 'inherit',
    lineHeight: 'inherit',
    padding: '0 2px',
    outline: 'none',
    cursor: 'pointer',
    '&:focus': {
        background: 'rgba(255,255,255,0.35)',
    },
    '& option': {
        color: '#000',
        background: '#fff',
    },
});

type PillComponentProps = {
    expressionType: Exclude<ExpressionType, 'text' | 'depending'>;
    label: string;
    paramDefs?: PillParamDef[];
    params?: PillParams;
    onUpdate?: (values: PillParams) => void;
    /**
     * When true, the inline param editors are hidden behind a gear toggle —
     * the pill renders as `<icon> <label> <gear>` by default, and clicking
     * the gear reveals the editors (`<icon> <params> <gear>`).
     * Used by the context pill where the configurable fallback is a power
     * user / debug concern; not the primary surface.
     */
    collapsible?: boolean;
};

export default function PillComponent({ expressionType, label, paramDefs, params, onUpdate, collapsible }: PillComponentProps) {
    const config = pillConfig[expressionType];
    const Icon = config.icon;
    const editable = !!(paramDefs && params && onUpdate);
    const [expanded, setExpanded] = useState(false);
    const showParams = editable && (!collapsible || expanded);

    const handleChange = (key: string, value: string, def: PillParamDef) => {
        if (!params || !onUpdate) return;
        const coerced = def.type === 'number' ? Number(value) : value;
        onUpdate({ ...params, [key]: coerced });
    };

    return (
        <Box
            component={"span"}
            sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: 0.3,
                backgroundColor: config.color,
                color: '#fff',
                borderRadius: 2,
                px: 0.6,
                py: 0.2,
                fontSize: '0.8em',
                userSelect: "text",
                cursor: "default",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                verticalAlign: "middle",
            }}
        >
            <Icon sx={{ fontSize: '1em' }} />
            {/* Collapsible pills (e.g. context) always show the label — gear and
                inline editors live to the right. Non-collapsible pills
                (Index/Generate/...) keep the legacy behaviour of replacing the
                label with the inline editors. */}
            {collapsible
                ? <span>{label}</span>
                : (editable && params
                    ? null
                    : <span>{label}</span>)}
            {editable && collapsible && (
                <Tooltip title={expanded ? 'Hide settings' : 'Configure'} placement="top" arrow>
                    <SettingsIcon
                        onClick={(e) => { e.stopPropagation(); setExpanded(v => !v); }}
                        onMouseDown={e => e.stopPropagation()}
                        sx={{
                            fontSize: '1em',
                            ml: 0.3,
                            cursor: 'pointer',
                            opacity: expanded ? 1 : 0.7,
                            '&:hover': { opacity: 1 },
                        }}
                    />
                </Tooltip>
            )}
            {showParams && params && paramDefs!.map((def, i) => (
                <span key={def.key}>
                    {i > 0 && <span style={{ opacity: 0.6, margin: '0 2px' }}>;</span>}
                    <Tooltip title={def.tooltip} placement="top" arrow>
                        {def.type === 'select' ? (
                            <InlineSelect
                                value={String(params[def.key] ?? '')}
                                onChange={e => handleChange(def.key, e.target.value, def)}
                                onClick={e => e.stopPropagation()}
                                onMouseDown={e => e.stopPropagation()}
                            >
                                {def.options?.map(opt => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                            </InlineSelect>
                        ) : (
                            <InlineInput
                                type={def.type}
                                value={String(params[def.key] ?? '')}
                                onChange={e => handleChange(def.key, e.target.value, def)}
                                onClick={e => e.stopPropagation()}
                                onMouseDown={e => e.stopPropagation()}
                                placeholder={def.placeholder}
                                min={def.min}
                                max={def.max}
                                style={{ width: `${(def.width ?? 6)}ch` }}
                            />
                        )}
                    </Tooltip>
                </span>
            ))}
        </Box>
    );
}
