import type { IForm } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";
import { useAtomValue, useSetAtom } from "jotai";
import { loadUserInfoAtom, userAtom } from "../../components/user/UserContext";
import FormSection from "./FormSection";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import { useDataContextSet } from "../../app/dataContext/DataContext";
import { useCallback, useEffect } from "react";
import { getHid } from "../../utils/helper";

/**
 * @file The user's own profile form (self-service, outside the admin area). After a save it loads
 * /users/info again, so a new language or time zone works without a page reload.
 */

// Hardcoded user profile form. This form lives outside the admin area so non-admins
// can edit their own profile. Kept as a custom component rather than a regular menu
// entry so the form can be swapped later without changing the navigation structure.
// It is the slim self-service form: avatar, real name, password, language and time zone to
// edit, username and email to see. Nothing here special-cases who may change what:
// the loaded record's `_can.readOnlyFields` makes FormSection render the fields a
// save would drop (username and email for a non-admin) read-only.
const PROFILE_FORM_HID = "Form.6acdd5204fe4aa0578ddd6aa";

export default function ProfileSection() {
    const user = useAtomValue(userAtom);
    const { data: formConfig } = useConfiguration<IForm>('/forms/' + PROFILE_FORM_HID);
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const loadUserInfo = useSetAtom(loadUserInfoAtom);

    // The saved record is the signed-in user, so the user atom must get the new values. If the
    // load fails the user keeps the old values until the next page load. The save itself is done.
    // A new language makes the global TranslationLoader load its strings again, and it shows only a
    // spinner while it loads. So all open tabs mount again and an unsaved create form is lost.
    const reloadUser = useCallback(() => {
        loadUserInfo().catch((e: unknown) => {
            console.warn("Could not load the user again after the profile save", e);
        });
    }, [loadUserInfo]);

    // Ensure the current user's id is set as contentId for the form
    useEffect(() => {
        if (user._hid) {
            setContentId({ contentId: getHid(user._hid) });
        }
    }, [user._hid, setContentId]);

    if (!formConfig) return <LoadingConfiguration />;

    return <FormSection form={{
        _hid: getHid(formConfig),
        type: "form",
        bundle: formConfig.bundle,
        name: formConfig.name,
        label: formConfig.label,
        description: formConfig.description,
        entity: getHid(formConfig.entity),
    }} onSaved={reloadUser} />;
}
