import type { IForm } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";
import { useAtomValue } from "jotai";
import { userAtom } from "../../components/user/UserContext";
import FormSection from "./FormSection";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import { useDataContextSet } from "../../app/dataContext/DataContext";
import { useEffect } from "react";

// Hardcoded user profile form. This form lives outside the admin area so non-admins
// can edit their own profile. Kept as a custom component rather than a regular menu
// entry so the form can be swapped later without changing the navigation structure.
const PROFILE_FORM_HID = "Form.6135e6083239bb6ee38142c8";

export default function ProfileSection() {
    const user = useAtomValue(userAtom);
    const { data: formConfig } = useConfiguration<IForm>('/forms/' + PROFILE_FORM_HID);
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");

    // Ensure the current user's id is set as contentId for the form
    useEffect(() => {
        if (user._hid) {
            setContentId({ contentId: user._hid.toString() });
        }
    }, [user._hid, setContentId]);

    if (!formConfig) return <LoadingConfiguration />;

    return <FormSection form={formConfig as any} />;
}
