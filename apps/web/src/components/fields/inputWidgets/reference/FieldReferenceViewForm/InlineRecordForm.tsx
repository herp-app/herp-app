import type { ReactElement } from "react";
import { useRef } from "react";
import { Button, FieldHighlight, Icon, Text } from "herp-ui";
import type { FormActionRef } from "../../../../forms/FormAction";
import type { FormCloseRef } from "../../../../forms/formHelper/FormWindowCloseHandler";
import { useT } from "../../../../translation/Translation";
import { DataContextProvider } from "../../../../../app/dataContext/DataContext";
import { InlineRecordContext } from "../../../../../app/modal/inlineRecordContext";
import { SingleColumnLayout } from "../../../../layout/singleColumnLayout";
import { MultipleListContext } from "../../multiple/multipleListContext";
import ReferenceSelectionForm from "./ReferenceSelectionForm";
import styles from "./InlineRecordForm.module.css";

/**
 * @file A reference field's small form, right below the field (`isCompactForm`): create the
 * referenced record, or edit the chosen one, where the person is working, instead of in a record
 * window. A panel titled by what it does ("New Address", "Edit Address"), the form, and its own
 * Cancel and Create / Update. Saving sets the record in the field (`onSaved`); Cancel and Escape go
 * through the form's close guard (the tab's "Save changes?" question for unsaved input). The form
 * learns it sits below a field (`InlineRecordContext`), so the question names it and saves it before
 * the record the field belongs to. The panel is narrow: the form's layout runs in one column
 * (`SingleColumnLayout`).
 */

type Props = {
    formId: string;
    /** The record to edit; none: a new one. */
    contentId?: string;
    /** The referenced record's kind, already translated ("Address"). */
    recordLabel: string;
    /** The record was saved: its hid goes into the field. */
    onSaved: (hid: string) => void;
    /** Closed without saving. */
    onCancel: () => void;
};

export default function InlineRecordForm({ formId, contentId, recordLabel, onSaved, onCancel }: Props): ReactElement {
    const t = useT();
    const actionRef = useRef<FormActionRef>(null);
    const closeRef = useRef<FormCloseRef>(null);
    const editing = contentId !== undefined;
    const title = editing ? t("Edit $title", { $title: recordLabel }) : t("New $title", { $title: recordLabel });

    const cancel = () => {
        if (closeRef.current) closeRef.current.onClose(onCancel);
        else onCancel();
    };

    return (
        <section
            className={styles.panel}
            aria-label={title}
            onKeyDown={(event) => {
                // Only from the panel itself: Escape in a popup of the form (portalled) closes that popup.
                if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
                event.preventDefault();
                event.stopPropagation();
                cancel();
            }}
        >
            <div className={styles.header}>
                <Icon name={editing ? "edit" : "add"} size="md" />
                <Text variant="bodyStrong" component="span">{title}</Text>
            </div>
            {/* The field's ring (another person in it) is not the ring of the fields of this form. */}
            <FieldHighlight>
                <InlineRecordContext.Provider value={{ label: recordLabel }}>
                    <SingleColumnLayout.Provider value>
                        <MultipleListContext.Provider value={null}>
                            <DataContextProvider contextName="referenceSelection">
                                <ReferenceSelectionForm formId={formId} contentId={contentId} onChange={onSaved} actionRef={actionRef} ref={closeRef} inline />
                            </DataContextProvider>
                        </MultipleListContext.Provider>
                    </SingleColumnLayout.Provider>
                </InlineRecordContext.Provider>
            </FieldHighlight>
            <div className={styles.actions}>
                <Button onClick={cancel}>{t("Cancel")}</Button>
                <Button variant="contained" onClick={() => actionRef.current?.saved()}>{editing ? t("Update") : t("Create")}</Button>
            </div>
        </section>
    );
}
