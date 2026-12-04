import type { ISchema, IValues } from "herp-types";
import { Alert, Button } from "herp-ui";
import { useState } from "react";
import generateTemporaryHid from "../../../../utils/generateTemporaryHid";
import Form from "../../../../components/forms/Form";
import { Modal } from "../../../../app/modal/Modal";
import { useT } from "../../../../components/translation/Translation";
import { APP_FORM_BUNDLE } from "../shared/appFormBundle";
import ProvisioningProgress from "./ProvisioningProgress";
import { useManagedProvisioning } from "./useManagedProvisioning";
import styles from "./AppAddManagedDialog.module.css";

/**
 * @file The dialog that adds an app by hand that herp runs itself (a managed app), for an app the
 * marketplace does not offer. The operator enters the image path, the core pulls the image and
 * starts the container, and the dialog shows the steps and the log of that run until the app has
 * registered or the run failed. The dashed card at the end of the marketplace opens it.
 */

const ADD_FORM_HID = generateTemporaryHid("Form");
const IMAGE_FIELD_HID = generateTemporaryHid("Field__string");

// The schema of the add form. Only the image path is asked. It holds the registry and the image,
// and the app reports its own name and version when it registers.
const schema: ISchema = {
    image: {
        _hid: IMAGE_FIELD_HID,
        type: "field",
        fieldType: "string",
        bundle: APP_FORM_BUNDLE,
        name: "image",
        label: "Image / Pull path",
        description: "Full image reference incl. registry and tag (e.g. ghcr.io/acme/shipping:1.0.0)",
    } as unknown as ISchema[string],
};

/**
 * It starts a provisioning on the server (pull the image, read the package, write the record) and
 * polls it. The steps are on the left, the log on the right.
 *
 * Nothing of the app runs here. The container starts only after the operator reviewed and
 * installed the app. So a failed add leaves nothing to clean up but the record.
 */
export default function AppAddManagedDialog({ open, onClose, onAdded }: {
    open: boolean;
    onClose: () => void;
    /** Called when the dialog closes after the app has registered. */
    onAdded?: () => void;
}) {
    const t = useT();
    const [formKey, setFormKey] = useState(0);
    const provisioning = useManagedProvisioning();
    const overall = provisioning.overall;

    const finish = (refresh: boolean) => {
        onClose();
        provisioning.reset();
        setFormKey((key) => key + 1);
        if (refresh) {
            onAdded?.();
        }
    };

    const submit = async (values: IValues) => {
        const image = String((values as { image?: unknown }).image ?? "").trim();
        if (image) {
            await provisioning.start(image);
        }
    };

    return (
        <Modal open={open} label={t("Add app manually")} size="lg" onClose={() => finish(overall === "registered")} showApply={false}>
            <div className={styles.body}>
                {!provisioning.provisioningId && (
                    <>
                        {provisioning.error && <Alert severity="error" className={styles.error}>{provisioning.error}</Alert>}
                        <Form
                            key={formKey}
                            hid={ADD_FORM_HID}
                            name="appAddManaged"
                            schema={schema}
                            publishContext={false}
                            values={{ _hid: "", image: "" } as IValues}
                            onSubmit={submit}
                        />
                    </>
                )}

                {provisioning.provisioningId && (
                    <>
                        {provisioning.error && <Alert severity="error" className={styles.error}>{provisioning.error}</Alert>}
                        <ProvisioningProgress provisioning={provisioning.provisioning} />
                        <div className={styles.actions}>
                            {overall === "running" && (
                                <Button onClick={() => finish(false)}>{t("Close")}</Button>
                            )}
                            {overall === "registered" && (
                                <Button variant="contained" onClick={() => finish(true)}>{t("Review & install")}</Button>
                            )}
                            {overall === "failed" && (
                                <>
                                    <Button color="warning" disabled={provisioning.removing} onClick={provisioning.discard}>{t("Discard")}</Button>
                                    <Button onClick={() => finish(false)}>{t("Close")}</Button>
                                </>
                            )}
                        </div>
                    </>
                )}
            </div>
        </Modal>
    );
}
