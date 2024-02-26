import { InputLabel, FormHelperText, Box } from '@mui/material';
import React from 'react';
import { IValues } from '../../../../app/IApp';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import T, { t } from '../../../translation/Translation';
import { IFieldsInputWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldString } from '../../types/IFieldString';
import ReactMde from "react-mde";
import "react-mde/lib/styles/css/react-mde-all.css";
import { MarkdownRenderer } from '../../displayWidgets/string/FieldStringMarkdown';
import { getOverrides } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';

interface IFieldStringMarkdownConfiguration extends IValues {
}

function FieldStringMarkdown(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringMarkdownConfiguration>>) {
    const { value, field, onChange, onFocus, error, errorShow, focusingUsers, editedUsers, overrides } = props;
    const fieldValue = (value === null || value === undefined) ? "" : value;
    const path = props.path ? props.path : [];
    const [selectedTab, setSelectedTab] = React.useState<"write" | "preview">(value ? "preview" : "write");
    const overrideProps = getOverrides("TextField", overrides, path);

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Box
            sx={{
                display: "flex",
                position: "relative",
            }}
        >
            <InputLabel
                id={`${field.name}-label`}
                required={field.optional ? false : true}
                sx={{mb: 2, flexGrow: 1, position: "static"}}
            >
                {overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
            </InputLabel>
            <FieldFocusingUsers  focusing={focusingUsers}  />
        </Box>
        <Box
            sx={{
                ".react-mde": {
                    color: "text.primary",
                    borderColor: "background.default",
                },
                ".mde-header": {
                    bgcolor: "background.paper",
                },
                ".mde-header ul.mde-header-group li.mde-header-item button": {
                    color: "text.primary",
                },
                ".mde-textarea-wrapper textarea.mde-text": {
                    bgcolor: "background.paper",
                    color: "text.primary",
                },
                ".mde-header .mde-tabs button": {
                    color: "text.secondary",
                },
                ".mde-header .mde-tabs button.selected": {
                    color: "text.primary",
                    border: "none",
                    borderBottom: "1px solid",
                    borderRadius: 0,
                },
                ".mde-preview-content": {
                    bgcolor: "background.paper",
                },
            }}
        >
            <ReactMde
                value={fieldValue}
                onChange={(value: string) => { onChange((value !== "") ? value : null, path); }}
                selectedTab={selectedTab}
                onTabChange={setSelectedTab}
                generateMarkdownPreview={markdown =>
                    Promise.resolve(<MarkdownRenderer>{markdown}</MarkdownRenderer>)
                }
                // loadSuggestions={loadSuggestions}
                childProps={{
                    writeButton: {
                        tabIndex: -1
                    },
                    textArea: {
                        onBlur: (e: React.FocusEvent<HTMLTextAreaElement>) => { props.onBlur(e.target.value); },
                        onFocus,
                    }
                }}
                // paste={{
                //     saveImage: save
                // }}
            />
        </Box>
        {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
        <FormHelperText
            error={errorShow && error ? true : false}
        >
            {errorShow && error ? t(error) : ""}
        </FormHelperText>
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldStringMarkdown;