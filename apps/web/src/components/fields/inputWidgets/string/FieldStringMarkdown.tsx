import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Box, FormHelperText, InputLabel, useTheme } from '@mui/material';
import { useCallback, useMemo, useRef } from 'react';
import {
    MDXEditor,
    type MDXEditorMethods,
    headingsPlugin,
    listsPlugin,
    linkPlugin,
    linkDialogPlugin,
    quotePlugin,
    thematicBreakPlugin,
    markdownShortcutPlugin,
    toolbarPlugin,
    BoldItalicUnderlineToggles,
    BlockTypeSelect,
    CreateLink,
    ListsToggle,
    UndoRedo,
    Separator,
} from '@mdxeditor/editor';
import '@mdxeditor/editor/style.css';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import T, { useT } from '../../../translation/Translation';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { herpPillsPlugin } from './FieldStringMarkdown/herpPillsPlugin';
import HerpPillsToolbarButton from './FieldStringMarkdown/HerpPillsToolbarButton';
import MentionTypeahead from '../../dataInputField/mention/MentionTypeahead';
import { normalizeEditorMarkdown } from '../../../../utils/markdownText';
import { isFieldInputDisabled } from '../../FieldUtils';

/**
 * @file Markdown input widget. It edits markdown in a WYSIWYG editor and,
 * where the form allows data input, inserts herp expression pills.
 */

interface IFieldStringMarkdownConfiguration extends IValues {}

/**
 * Markdown input widget powered by MDXEditor (Lexical under the hood).
 * It is a WYSIWYG editor, with no separate write and preview views.
 *
 * Pills come from `herpPillsPlugin` and its toolbar button. So the widget
 * sets `hasDataInput = true`, and the surrounding `Field` skips the
 * `DataInputWrapper`. The button shows only where the form allows data input
 * (`formConfiguration.allowDataInput`), as the wrapper does for other widgets:
 * in a plain form, such as a reply text, a pill would be sent as it is.
 */
function FieldStringMarkdown(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringMarkdownConfiguration>>) {
    const t = useT();
    const theme = useTheme();
    const isDark = theme.palette.mode === 'dark';
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, formConfiguration } = props;
    // `compact` (widget configuration): one line without label and toolbar until focused, then the
    // full editor (the timeline's comment box, designer 2026-11-19); `placeholder` shows while empty.
    const widgetConfiguration = (props.widget?.configuration ?? {}) as { compact?: boolean; placeholder?: string };
    const compact = widgetConfiguration.compact === true;
    const fieldValue = (value === null || value === undefined) ? '' : String(value);
    const path = props.path ? props.path : [];
    const editorRef = useRef<MDXEditorMethods>(null);
    // The editor edits in a contenteditable, which a disabled frame around it does not switch
    // off, so it reads the flag itself; the toolbar follows it.
    const disabled = isFieldInputDisabled(field, formConfiguration);
    // `@`-mention is opt-in per field: enabled when the field allows the
    // `mention` expression (e.g. the comment widget). Default off.
    const allowMention = !!field.expressions?.allowed?.includes('mention');
    const allowPills = formConfiguration?.allowDataInput === true;
    // Capture initial markdown — MDXEditor reads `markdown` only on mount;
    // subsequent setValue must go through the imperative ref. We don't push
    // outside-driven updates back into the editor here because the only
    // outside change in this flow is the user typing in the very editor.
    const initialMarkdown = useMemo(() => fieldValue, []); // eslint-disable-line react-hooks/exhaustive-deps

    // The editor's markdown carries `&#x20;` for whitespace it would otherwise
    // lose — stored, that reference showed up literally wherever the text is
    // rendered. Normalized before it leaves the widget (see markdownText).
    const handleChange = useCallback((markdown: string) => {
        const normalized = normalizeEditorMarkdown(markdown);
        onChange(normalized !== '' ? normalized : null, path);
    }, [onChange, path]);

    const handleBlur = useCallback(() => {
        // MDXEditor's onBlur doesn't carry a value; pull via the ref.
        const md = normalizeEditorMarkdown(editorRef.current?.getMarkdown() ?? '');
        onBlur(md !== '' ? md : null);
    }, [onBlur]);

    const plugins = useMemo(() => [
        headingsPlugin(),
        listsPlugin(),
        linkPlugin(),
        linkDialogPlugin(),
        quotePlugin(),
        thematicBreakPlugin(),
        markdownShortcutPlugin(),
        // Registers herp expression pill nodes (context, date, menuLink, …)
        // and bidirectional `{{...}}` ↔ pill node markdown serialisation.
        herpPillsPlugin(),
        toolbarPlugin({
            toolbarContents: () => (
                <>
                    <UndoRedo />
                    <Separator />
                    <BoldItalicUnderlineToggles />
                    <Separator />
                    <BlockTypeSelect />
                    <ListsToggle />
                    <Separator />
                    <CreateLink />
                    {allowPills ? (
                        <>
                            <Separator />
                            <HerpPillsToolbarButton acceptData={field} scope={formConfiguration?.dataInputScope} />
                        </>
                    ) : null}
                    {/* Renders nothing in the toolbar — only a caret popover on `@`. */}
                    <MentionTypeahead allowMention={allowMention} />
                </>
            ),
        }),
    ], [field, allowMention, allowPills, formConfiguration?.dataInputScope]);

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            {/* mt:2 mirrors what MUI's `<TextField margin="normal">` adds
                above its label so the row of stacked fields keeps a
                consistent rhythm and the label stays clear of any
                preceding field's helperText / focus ring. */}
            {!compact && <Box sx={{ display: 'flex', position: 'relative', mt: 2, mb: 0.5 }}>
                <InputLabel
                    id={`${field.name}-label`}
                    required={!field.optional}
                    sx={{
                        flexGrow: 1,
                        position: 'static',
                        // MUI's InputLabel ships with a `transform` that
                        // shrinks + lifts it — undo that here so the
                        // label sits in normal flow above the editor.
                        transform: 'none',
                        fontSize: '0.75rem',
                    }}
                >
                    <T>{field.label}</T>
                </InputLabel>
                <FieldFocusingUsers focusing={focusingUsers} />
            </Box>}
            <Box
                // MDXEditor ships built-in dark-mode variables under the
                // `.dark-theme` selector. Add the class when MUI is in
                // dark mode so toolbar / editable area pick up the right
                // foreground colours (default was light only — black
                // text on a dark MUI background was unreadable).
                className={isDark ? 'dark-theme' : undefined}
                sx={{
                    border: 1,
                    borderColor: errorShow && error ? 'error.main' : 'divider',
                    borderRadius: 1,
                    bgcolor: 'background.paper',
                    '--baseBg': 'transparent',
                    // The editor paints its selects and popups in a fixed white `--basePageBg`, also in
                    // dark mode: the kit's colour of floating surfaces follows the theme.
                    '--basePageBg': 'var(--herp-color-surface-raised)',
                    '& .mdxeditor-toolbar': {
                        backgroundColor: 'background.default',
                        borderBottom: 1,
                        borderColor: 'divider',
                        flexWrap: 'wrap',
                    },
                    '& .mdxeditor-rich-text-editor': {
                        minHeight: 120,
                    },
                    ...(compact ? {
                        '&:not(:focus-within) .mdxeditor-toolbar': { display: 'none' },
                        '&:not(:focus-within) .mdxeditor-rich-text-editor': { minHeight: 0 },
                    } : {}),
                }}
                onFocusCapture={onFocus}
            >
                <MDXEditor
                    ref={editorRef}
                    markdown={initialMarkdown}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    plugins={plugins}
                    readOnly={disabled}
                    contentEditableClassName="mdxeditor-rich-text-editor"
                    placeholder={widgetConfiguration.placeholder ? t(widgetConfiguration.placeholder) : undefined}
                />
            </Box>
            {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
            <FormHelperText error={!!(errorShow && error)}>
                {errorShow && error ? t(error) : ''}
            </FormHelperText>
        </FieldEditedUsersDefaultWrapper>
    );
}

// Tell the `Field` renderer not to wrap us in `DataInputWrapper`. The
// editor speaks pill-syntax natively via `herpPillsPlugin` + the toolbar
// button — no need to switch to a separate DataInput-mode widget.
FieldStringMarkdown.hasDataInput = true;

export default FieldStringMarkdown;
