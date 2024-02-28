import {LexicalComposer} from '@lexical/react/LexicalComposer';
import {RichTextPlugin} from '@lexical/react/LexicalRichTextPlugin';
import {ContentEditable as ContentEditableUnstyled} from '@lexical/react/LexicalContentEditable';
import {HistoryPlugin} from '@lexical/react/LexicalHistoryPlugin';
import LexicalErrorBoundary from '@lexical/react/LexicalErrorBoundary';
import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import { Box, ClickAwayListener, FormControl, FormHelperText, InputLabel, Tooltip, styled } from '@mui/material';
import { useEffect, useState } from 'react';
import { EditorState } from 'lexical';
import { DataNode } from './nodes/DataNode';
import DataPlugin from './plugins/DataPlugin';
import NotchedOutline from "@mui/material/OutlinedInput/NotchedOutline";
import PillSelector from './pillSelector/PillSelector';
import lexicalToHerpStringifier from './utils/lexicalToHerpStringifier';
import herpStringToLexical from './utils/herpStringToLexical';
import { DateNode } from './nodes/DateNode';
import DatePlugin from './plugins/DatePlugin';
import { IField } from '../IFields';
import { ISchema } from '../ISchema';
import { camelCase } from 'lodash';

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
    helperText?: string;
    acceptData: ISchema | IField;
    placeholder?: string;
};

export default function DataInput({onChange, value, label, helperText, acceptData, placeholder}: DataInputProps) {
    const initialConfig = {
        namespace: 'MyEditor',
        theme: {},
        onError,
        nodes: [
            DataNode,
            DateNode,
        ],
        editorState: herpStringToLexical(value),

      };

      const [open, setOpen] = useState(false);
      const handleTooltipClose = () => {
        setOpen(false);
      };
    
      const handleTooltipOpen = () => {
        setOpen(true);
      };

      const onChangeTransformer = (editorState: EditorState) => {
        const value = lexicalToHerpStringifier(editorState);
        if (onChange) onChange(value);
      }

      return (
        <LexicalComposer initialConfig={initialConfig}>
                <DataPlugin />
                <DatePlugin />

                <ClickAwayListener onClickAway={handleTooltipClose}>
                    <div>
                        <Tooltip
                            onClose={handleTooltipClose}
                            open={open}
                            disableFocusListener
                            disableHoverListener
                            disableTouchListener
                            title={<PillSelector acceptData={acceptData} />}
                            arrow
                            placement="right"
                        >
                            <FormControl
                            fullWidth
                            variant="outlined"
                            sx={{
                                mt: 2,
                                mb: 1,
                            }}
                        >
                            <RichTextPlugin
                                
                                contentEditable={<>

                                        <InputLabel shrink={true}  htmlFor={camelCase(label)} >{label}</InputLabel>

                                        <Box
                                            sx={{
                                                position: "relative",
                                            }}
                                        >

                                            <ContentEditable id={camelCase(label)} onFocus={handleTooltipOpen} />
                                            <Outline label={label} notched={true} />
                                        </Box>

                                        {helperText && <FormHelperText id="my-helper-text">{helperText}</FormHelperText>}
                                </>}
                                placeholder={placeholder ? <Placeholder>{placeholder}</Placeholder> : null}
                                ErrorBoundary={LexicalErrorBoundary}
                            />
                        </FormControl>
                        
                        </Tooltip>
                    </div>
                </ClickAwayListener>

                <HistoryPlugin />
                <OnChangePlugin onChange={onChangeTransformer} />
        </LexicalComposer>
      );
}

// When the editor changes, you can get notified via the
// OnChangePlugin!
function OnChangePlugin({ onChange }: {onChange: (editorState: EditorState) => void}) {
    // Access the editor through the LexicalComposerContext
    const [editor] = useLexicalComposerContext();
    // Wrap our listener in useEffect to handle the teardown and avoid stale references.
    useEffect(() => {
      // most listeners return a teardown function that can be called to clean them up.
      return editor.registerUpdateListener(({editorState}) => {
        // call onChange here to pass the latest state up to the parent.
        onChange(editorState);
      });
    }, [editor, onChange]);

    return null;
  
  }