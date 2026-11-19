import type { EditorState } from 'lexical';
import type { IDataInputScope, IField, IFieldExpressions, ISchema } from 'herp-types';
import {LexicalComposer} from '@lexical/react/LexicalComposer';
import {RichTextPlugin} from '@lexical/react/LexicalRichTextPlugin';
import {ContentEditable as ContentEditableUnstyled} from '@lexical/react/LexicalContentEditable';
import {HistoryPlugin} from '@lexical/react/LexicalHistoryPlugin';
import {LexicalErrorBoundary} from '@lexical/react/LexicalErrorBoundary';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import { Box, FormControl, FormHelperText, InputLabel, Popover, styled } from '@mui/material';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DataNode } from './nodes/DataNode';
import { DateNode } from './nodes/DateNode';
import { IndexNode } from './nodes/IndexNode';
import { ConfigNode } from './nodes/ConfigNode';
import { GenerateNode } from './nodes/GenerateNode';
import { ParentIndexNode } from './nodes/ParentIndexNode';
import { MenuLinkNode } from './nodes/MenuLinkNode';
import { MentionNode } from './nodes/MentionNode';
import { TranslateNode } from './nodes/TranslateNode';
import DataPlugin from './plugins/DataPlugin';
import DatePlugin from './plugins/DatePlugin';
import IndexPlugin from './plugins/IndexPlugin';
import ConfigPlugin from './plugins/ConfigPlugin';
import GeneratePlugin from './plugins/GeneratePlugin';
import ParentIndexPlugin from './plugins/ParentIndexPlugin';
import MenuLinkPlugin from './plugins/MenuLinkPlugin';
import MentionPlugin from './plugins/MentionPlugin';
import TranslatePlugin from './plugins/TranslatePlugin';
import SlashCommandPlugin from './plugins/SlashCommandPlugin';
import MentionTypeahead from './mention/MentionTypeahead';
import NotchedOutline from "@mui/material/OutlinedInput/NotchedOutline";
import PillSelector from './pillSelector/PillSelector';
import lexicalToHerpStringifier from './utils/lexicalToHerpStringifier';
import herpStringToLexical from './utils/herpStringToLexical';
import { camelCase } from 'lodash';

/**
 * @file The data input: a Lexical editor for a herp string with expression pills (context values,
 * mentions, menu links, translations) inserted through a slash menu, in an outlined MUI frame with
 * label and helper text. Its editor is named by its label, or by `ariaLabel` while the label is hidden.
 */

const ContentEditable = styled(ContentEditableUnstyled)(({theme}) => ({
    borderColor: "rgba(255, 255, 255, 0.23)",
    borderStyle: "solid",
    borderWidth: 0,
    borderRadius: 4,
    outline: "none",
    padding: "8px 14px",
    minHeight: "1.5em",
    "&:focus": {
        boxShadow: "none",
        borderColor: theme.palette.primary.main,
        outline: "none",
    },
    "& p": {
        paddingTop: 0,
        paddingBottom: 0,
        margin: 0,
    }
}));

const Outline = styled(NotchedOutline)(({theme}) => ({
    borderRadius: 4,
}));

const Placeholder = styled(Box)(({theme}) => ({
    borderRadius: 4,
    position: "absolute",
    top: "8px",
    left: "14px",
    pointerEvents: "none",
}));

function onError(error: Error) {
    console.error(error);
}

type DataInputProps = {
    onChange?: (value: string) => void;
    onBlur?: (value: string) => void;
    onFocus?: () => void;
    value?: string;
    label: string;
    /** The editor's accessible name while `label` is hidden (empty), e.g. under a left label row. */
    ariaLabel?: string;
    helperText?: string;
    acceptData: ISchema | IField;
    placeholder?: string;
    expressions?: IFieldExpressions;
    error?: boolean;
    required?: boolean;
    disabled?: boolean;
    endAdornment?: React.ReactNode;
    scope?: IDataInputScope;
};

export default function DataInput({onChange, value, label, ariaLabel, helperText, acceptData, placeholder, expressions, error, required, disabled, endAdornment, scope}: DataInputProps) {
    const initialConfig = {
        namespace: 'MyEditor',
        theme: {},
        onError,
        nodes: [
            DataNode,
            DateNode,
            IndexNode,
            ConfigNode,
            GenerateNode,
            ParentIndexNode,
            MenuLinkNode,
            MentionNode,
            TranslateNode,
        ],
        editorState: herpStringToLexical(value),
        editable: !disabled,
      };

      const fieldRef = useRef<HTMLDivElement>(null);
      const [open, setOpen] = useState(false);
      const [query, setQuery] = useState('');

      const handleOpen = useCallback((_el: HTMLElement, q: string) => {
        // Clean up temp anchor from SlashCommandPlugin
        if (_el.parentNode) _el.parentNode.removeChild(_el);
        setOpen(true);
        setQuery(q);
      }, []);

      const handleClose = useCallback(() => {
        setOpen(false);
        setQuery('');
      }, []);

      const handleQueryChange = useCallback((q: string) => {
        setQuery(q);
      }, []);

      const onChangeTransformer = (editorState: EditorState) => {
        const value = lexicalToHerpStringifier(editorState);
        if (onChange) onChange(value);
      }

      return (
        <LexicalComposer initialConfig={initialConfig}>
                <DataPlugin />
                <DatePlugin />
                <IndexPlugin />
                <ConfigPlugin />
                <GeneratePlugin />
                <ParentIndexPlugin />
                <MenuLinkPlugin />
                <MentionPlugin />
                <TranslatePlugin />
                <SlashCommandPlugin onOpen={handleOpen} onClose={handleClose} onQueryChange={handleQueryChange} isOpen={open} />
                <MentionTypeahead allowMention={!!expressions?.allowed?.includes('mention')} />

                <FormControl
                    ref={fieldRef}
                    fullWidth
                    variant="outlined"
                    error={error}
                    required={required}
                    disabled={disabled}
                    sx={{
                        mt: 2,
                        mb: 1,
                    }}
                >
                    <RichTextPlugin
                        contentEditable={<>
                                <InputLabel shrink={true} htmlFor={camelCase(label)}>{label}</InputLabel>
                                <Box sx={{ position: "relative", display: "flex", alignItems: "center" }}>
                                    {/* A contenteditable is no labelable element: <label htmlFor> never names it, aria-label does. */}
                                    <ContentEditable id={camelCase(label)} ariaLabel={label || ariaLabel || undefined} style={{ flex: 1 }} />
                                    {endAdornment}
                                    <Outline label={label} notched={true} />
                                </Box>
                                {helperText && <FormHelperText>{helperText}</FormHelperText>}
                        </>}
                        placeholder={placeholder ? <Placeholder>{placeholder}</Placeholder> : null}
                        ErrorBoundary={LexicalErrorBoundary}
                    />
                </FormControl>

                <Popover
                    open={open}
                    anchorEl={fieldRef.current}
                    onClose={handleClose}
                    anchorOrigin={{
                        vertical: 'bottom',
                        horizontal: 'left',
                    }}
                    transformOrigin={{
                        vertical: 'top',
                        horizontal: 'left',
                    }}
                    disableAutoFocus
                    disableEnforceFocus
                    disableRestoreFocus
                    // Cap the popover to the viewport so a long pill list scrolls
                    // internally and stays fully reachable even when the field is
                    // near the bottom of the page (MUI clamps it into view).
                    slotProps={{ paper: { sx: { maxHeight: 'min(60vh, 520px)', display: 'flex', flexDirection: 'column' } } }}
                >
                    <Box sx={{ p: 1, minWidth: 250, display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                        <PillSelector acceptData={acceptData} expressions={expressions} query={query} scope={scope} />
                    </Box>
                </Popover>

                <HistoryPlugin />
                <OnChangePlugin onChange={onChangeTransformer} />
                <EditablePlugin editable={!disabled} />
        </LexicalComposer>
      );
}

/**
 * Switches the editor off while the field is disabled. The disabled FormControl only greys the
 * frame: a contenteditable inside it keeps taking input unless the editor itself is read-only.
 */
function EditablePlugin({ editable }: { editable: boolean }) {
    const [editor] = useLexicalComposerContext();
    useEffect(() => {
        editor.setEditable(editable);
    }, [editor, editable]);

    return null;
}

function OnChangePlugin({ onChange }: {onChange: (editorState: EditorState) => void}) {
    const [editor] = useLexicalComposerContext();
    useEffect(() => {
      return editor.registerUpdateListener(({editorState}) => {
        onChange(editorState);
      });
    }, [editor, onChange]);

    return null;
  }
