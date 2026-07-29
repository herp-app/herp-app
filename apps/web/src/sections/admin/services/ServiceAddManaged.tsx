import type { ISchema, IValues } from "herp-types";
import { useState } from "react";
import Axios from "axios";
import { Alert, Box, Button } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import Config from "../../../Config";
import generateTemporaryHid from "../../../utils/generateTemporaryHid";
import Form from "../../../components/forms/Form";
import { Modal } from "../../../app/modal/Modal";
import { useT } from "../../../components/translation/Translation";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const ADD_FORM_HID = generateTemporaryHid("Form");
const IMAGE_FIELD_HID = generateTemporaryHid("Field__string");
const NAME_FIELD_HID = generateTemporaryHid("Field__string");
const PULL_FIELD_HID = generateTemporaryHid("Field__string");

// Hard-coded input schema for the managed-service add form. Per CLAUDE.md all user input goes
// through <Form>; matching string widgets are the sensible default for these plain-text fields.
const schema: ISchema = {
    image: {
        _hid: IMAGE_FIELD_HID,
        type: "field",
        fieldType: "string",
        bundle: BUNDLE,
        name: "image",
        label: "Container Image",
        description: "Image reference incl. tag or digest (e.g. ghcr.io/acme/shipping:1.0.0)",
    } as unknown as ISchema[string],
    name: {
        _hid: NAME_FIELD_HID,
        type: "field",
        fieldType: "string",
        bundle: BUNDLE,
        name: "name",
        label: "Service Name",
        description: "Unique network name the container is reachable by",
    } as unknown as ISchema[string],
    pullSource: {
        _hid: PULL_FIELD_HID,
        type: "field",
        fieldType: "string",
        bundle: BUNDLE,
        name: "pullSource",
        label: "Pull Source",
        description: "Optional registry or pull server the image is fetched from",
        optional: true,
    } as unknown as ISchema[string],
};

/**
 * "Add service" action for the services list: pulls an image and runs its container through the
 * core (POST /services/managed). The service self-registers once it boots, so nothing appears in the
 * list immediately — the dialog just confirms the container was started.
 */
export default function ServiceAddManaged({ onAdded }: { onAdded?: () => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [formKey, setFormKey] = useState(0);
    const [error, setError] = useState<string>();

    const handleClose = () => {
        setOpen(false);
        setError(undefined);
    };

    return (
        <>
            <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => setOpen(true)}>
                {t("Add service")}
            </Button>

            <Modal open={open} label={t("Add service")} size="md" onClose={handleClose} showApply={false}>
                <Box sx={{ p: 2 }}>
                    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                    <Form
                        key={formKey}
                        hid={ADD_FORM_HID}
                        name="serviceAddManaged"
                        schema={schema}
                        publishContext={false}
                        values={{ _hid: "", image: "", name: "", pullSource: "" } as IValues}
                        onSubmit={async (values: IValues) => {
                            const image = String((values as { image?: unknown }).image ?? "").trim();
                            const name = String((values as { name?: unknown }).name ?? "").trim();
                            const pullSource = String((values as { pullSource?: unknown }).pullSource ?? "").trim();
                            if (!image || !name) {
                                return;
                            }
                            setError(undefined);
                            try {
                                await Axios.post(`${Config.backend_uri}/services/managed`, {
                                    image,
                                    name,
                                    ...(pullSource ? { pullSource } : {}),
                                });
                                setFormKey((key) => key + 1);
                                handleClose();
                                onAdded?.();
                            } catch (e) {
                                const message = Axios.isAxiosError(e)
                                    ? (e.response?.data as { message?: string })?.message ?? e.message
                                    : e instanceof Error ? e.message : "Could not add the service";
                                setError(message);
                            }
                        }}
                    />
                </Box>
            </Modal>
        </>
    );
}
