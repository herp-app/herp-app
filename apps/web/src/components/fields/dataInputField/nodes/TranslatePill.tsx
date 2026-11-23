import {
    Box,
    Button,
    IconButton,
    MenuItem,
    Popover,
    Stack,
    TextField,
    Tooltip,
} from '@mui/material';
import { Text } from "herp-ui";
import TranslateIcon from '@mui/icons-material/Translate';
import SettingsIcon from '@mui/icons-material/Settings';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import { useState } from 'react';
import pillConfig from '../pillConfig';

const COLOR = pillConfig.translation?.color ?? '#4527a0';
const OPERATORS = ['=', '!=', '>', '<', '>=', '<='] as const;

type ReplacerRow = { name: string; value: string };
type PluralRow = { op: string; value: string; form: string };

/**
 * Renders a translate region as seamless `{ text }` (the inner text behaves
 * like inline editable text between the braces) plus a cog that opens the
 * replacer + plural configuration. The replacer maps `$var` placeholders to
 * value templates (resolved at runtime); the plural builder generates a
 * `{{d(...)}}` conditional appended to the text.
 */
export default function TranslatePill({
    text, replacer, onChange,
}: {
    text: string;
    replacer: Record<string, string>;
    onChange: (text: string, replacer: Record<string, string>) => void;
}) {
    const [localText, setLocalText] = useState(text);
    const [rows, setRows] = useState<ReplacerRow[]>(
        () => Object.entries(replacer).map(([name, value]) => ({ name, value })),
    );
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);

    // Plural builder (local-only until inserted into the text).
    const [pluralVar, setPluralVar] = useState('');
    const [pluralRows, setPluralRows] = useState<PluralRow[]>([{ op: '=', value: '1', form: '' }]);
    const [pluralDefault, setPluralDefault] = useState('');

    const commit = (nextText: string, nextRows: ReplacerRow[]) => {
        const map: Record<string, string> = {};
        for (const r of nextRows) {
            if (r.name.trim()) map[r.name.trim()] = r.value;
        }
        onChange(nextText, map);
    };

    const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        setLocalText(e.target.value);
        commit(e.target.value, rows);
    };

    const updateRow = (idx: number, patch: Partial<ReplacerRow>) => {
        const next = rows.slice();
        next[idx] = { ...next[idx], ...patch };
        setRows(next);
        commit(localText, next);
    };
    const addRow = () => setRows([...rows, { name: '', value: '' }]);
    const removeRow = (idx: number) => {
        const next = rows.filter((_, i) => i !== idx);
        setRows(next);
        commit(localText, next);
    };

    const insertPlural = () => {
        if (!pluralVar.trim()) return;
        const parts = pluralRows
            .filter((r) => r.form.trim())
            .map((r) => `${pluralVar.trim()} ${r.op} ${r.value.trim()} >> ${r.form.trim()}`);
        parts.push(`>> ${pluralDefault.trim()}`);
        const dExpr = `{{d(${parts.join('; ')})}}`;
        const nextText = localText ? `${localText} ${dExpr}` : dExpr;
        setLocalText(nextText);
        commit(nextText, rows);
    };

    // Auto-size the textarea to its content so it reads like inline text,
    // while still allowing newlines (markdown) via Enter.
    const lines = localText.split('\n');
    const cols = Math.max(6, ...lines.map((l) => l.length + 1));
    const lineCount = Math.max(1, lines.length);

    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'flex-start',
                gap: 0.4,
                verticalAlign: 'middle',
            }}
        >
            {/* Left cap: a filled rounded chip like the neighbouring pills. */}
            <Box
                component="span"
                sx={{
                    display: 'inline-flex', alignItems: 'center', gap: 0.25,
                    backgroundColor: COLOR, color: '#fff', borderRadius: 2,
                    px: 0.6, py: 0.2, fontSize: '0.85em', lineHeight: 1.4,
                    userSelect: 'none',
                }}
            >
                <TranslateIcon sx={{ fontSize: '1em' }} />
                <Box component="span">{'{'}</Box>
            </Box>
            <Box
                component="textarea"
                value={localText}
                onChange={handleTextChange}
                // Keep keystrokes (Enter, arrows, …) inside the textarea
                // instead of bubbling to the surrounding Lexical editor.
                onKeyDown={(e: React.KeyboardEvent) => e.stopPropagation()}
                placeholder="text…"
                spellCheck={false}
                rows={lineCount}
                sx={{
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    color: 'text.primary',
                    font: 'inherit',
                    lineHeight: 'inherit',
                    p: 0,
                    mx: 0.25,
                    resize: 'none',
                    overflow: 'hidden',
                    whiteSpace: 'pre-wrap',
                    width: `${cols}ch`,
                    minWidth: '6ch',
                }}
            />
            {/* Right cap: closing brace + the config cog, same filled chip. */}
            <Box
                component="span"
                sx={{
                    display: 'inline-flex', alignItems: 'center', gap: 0.25,
                    backgroundColor: COLOR, color: '#fff', borderRadius: 2,
                    px: 0.6, py: 0.2, fontSize: '0.85em', lineHeight: 1.4,
                    userSelect: 'none',
                }}
            >
                <Box component="span">{'}'}</Box>
                <Tooltip title="Replacer & plural">
                    <IconButton size="small" onClick={(e) => setAnchor(e.currentTarget)} sx={{ p: 0, color: 'inherit' }}>
                        <SettingsIcon sx={{ fontSize: '0.9em' }} />
                    </IconButton>
                </Tooltip>
            </Box>

            <Popover
                open={!!anchor}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            >
                <Stack spacing={1.5} sx={{ p: 2, width: 360 }}>
                    <Box>
                        <Text variant="caption" color="muted">
                            Replacer — map a $variable in the text to a value or expression.
                        </Text>
                        <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                            {rows.map((row, idx) => (
                                <Box key={idx} sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                                    <TextField
                                        size="small"
                                        placeholder="$var"
                                        value={row.name}
                                        onChange={(e) => updateRow(idx, { name: e.target.value })}
                                        sx={{ width: 100 }}
                                    />
                                    <TextField
                                        size="small"
                                        placeholder="value or {{context(...)}}"
                                        value={row.value}
                                        onChange={(e) => updateRow(idx, { value: e.target.value })}
                                        sx={{ flexGrow: 1 }}
                                    />
                                    <IconButton size="small" onClick={() => removeRow(idx)}>
                                        <CloseIcon fontSize="small" />
                                    </IconButton>
                                </Box>
                            ))}
                            <Button size="small" startIcon={<AddIcon />} onClick={addRow} sx={{ alignSelf: 'flex-start' }}>
                                Add variable
                            </Button>
                        </Stack>
                    </Box>

                    <Box>
                        <Text variant="caption" color="muted">
                            Plural — build a condition on a count variable, inserted as a {'{{d(…)}}'} block.
                        </Text>
                        <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                            <TextField
                                size="small"
                                placeholder="count variable, e.g. $count"
                                value={pluralVar}
                                onChange={(e) => setPluralVar(e.target.value)}
                            />
                            {pluralRows.map((row, idx) => (
                                <Box key={idx} sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                                    <TextField
                                        select
                                        size="small"
                                        value={row.op}
                                        onChange={(e) => {
                                            const next = pluralRows.slice();
                                            next[idx] = { ...next[idx], op: e.target.value };
                                            setPluralRows(next);
                                        }}
                                        sx={{ width: 70 }}
                                    >
                                        {OPERATORS.map((op) => <MenuItem key={op} value={op}>{op}</MenuItem>)}
                                    </TextField>
                                    <TextField
                                        size="small"
                                        placeholder="value"
                                        value={row.value}
                                        onChange={(e) => {
                                            const next = pluralRows.slice();
                                            next[idx] = { ...next[idx], value: e.target.value };
                                            setPluralRows(next);
                                        }}
                                        sx={{ width: 70 }}
                                    />
                                    <TextField
                                        size="small"
                                        placeholder="form (e.g. item)"
                                        value={row.form}
                                        onChange={(e) => {
                                            const next = pluralRows.slice();
                                            next[idx] = { ...next[idx], form: e.target.value };
                                            setPluralRows(next);
                                        }}
                                        sx={{ flexGrow: 1 }}
                                    />
                                    <IconButton
                                        size="small"
                                        onClick={() => setPluralRows(pluralRows.filter((_, i) => i !== idx))}
                                    >
                                        <CloseIcon fontSize="small" />
                                    </IconButton>
                                </Box>
                            ))}
                            <Button
                                size="small"
                                startIcon={<AddIcon />}
                                onClick={() => setPluralRows([...pluralRows, { op: '=', value: '', form: '' }])}
                                sx={{ alignSelf: 'flex-start' }}
                            >
                                Add condition
                            </Button>
                            <TextField
                                size="small"
                                placeholder="default form (e.g. items)"
                                value={pluralDefault}
                                onChange={(e) => setPluralDefault(e.target.value)}
                            />
                            <Button size="small" variant="outlined" onClick={insertPlural} sx={{ alignSelf: 'flex-start' }}>
                                Insert plural
                            </Button>
                        </Stack>
                    </Box>
                </Stack>
            </Popover>
        </Box>
    );
}
