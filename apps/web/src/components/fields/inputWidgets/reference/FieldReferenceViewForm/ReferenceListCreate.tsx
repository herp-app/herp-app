import type { ReactElement } from "react";
import { useState } from "react";
import { Button, Icon } from "herp-ui";
import { useT } from "../../../../translation/Translation";
import type { IFieldReferenceViewFormConfiguration } from "./FieldReferenceViewForm";
import InlineRecordForm from "./InlineRecordForm";
import ReferenceSelectionModal from "./ReferenceSelectionModal";
import { useRecordFormPlacement } from "./useRecordFormPlacement";
import styles from "./FieldReferenceViewForm.module.css";

/**
 * @file Creating a new record for a list of references (a customer's addresses), at the end of the
 * list: a "Create new Address" button (the new-record icon, as on every create button of herp) beside
 * the list's add button. It opens the record's create form below
 * the list when the form is small, else the record window; the saved record is added to the list
 * (`onCreated`), Cancel leaves the list as it was. The list learns when the form opens and closes
 * (`onOpenChange`), so it can place its add button below the form meanwhile.
 */

type Props = {
    /** The item widget's configuration: its `createForm` is the form. */
    configuration: IFieldReferenceViewFormConfiguration;
    /** The referenced record's kind, already translated ("Address"). */
    recordLabel: string;
    onCreated: (hid: string) => void;
    onOpenChange?: (open: boolean) => void;
};

export default function ReferenceListCreate({ configuration, recordLabel, onCreated, onOpenChange }: Props): ReactElement {
    const t = useT();
    const [open, setOpen] = useState(false);
    const formId = open ? configuration.createForm : undefined;
    const placement = useRecordFormPlacement(formId, false);
    const change = (next: boolean) => {
        setOpen(next);
        onOpenChange?.(next);
    };
    const created = (hid: string) => {
        change(false);
        onCreated(hid);
    };

    return <>
        {!open && <Button variant="outlined" startIcon={<Icon name="note_add" size="md" />} onClick={() => change(true)}>
            {t("Create new %title%", { "%title%": recordLabel })}
        </Button>}
        {open && placement.inline && formId && <InlineRecordForm formId={formId} recordLabel={recordLabel} onSaved={created} onCancel={() => change(false)} />}
        {open && placement.window && <div className={styles.docked}>
            <Icon name="vertical_split" size="sm" />
            {t("Being created in the record window; saving adds it to the list.")}
        </div>}
        <ReferenceSelectionModal
            open={open && placement.window}
            initialAction="createForm"
            title={t("New $title", { $title: recordLabel })}
            recordLabel={recordLabel}
            configuration={configuration}
            handleClose={() => change(false)}
            onChange={created}
        />
    </>;
}
