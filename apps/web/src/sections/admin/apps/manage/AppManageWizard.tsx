import type { IApp } from "herp-types";
import { useCallback, useState } from "react";
import { getHid } from "../../../../utils/helper";
import AppInstallWizard from "../wizards/AppInstallWizard";
import AppUpdateWizard from "../wizards/AppUpdateWizard";

/**
 * @file The wizard button in the header of an app's page: the install wizard for an app that is
 * not installed, the update wizard for one that is. The install wizard stays mounted while its
 * dialog is open. A finished install makes the server send `app:state`, the page loads the app
 * again and `installed` flips while the dialog still shows the result and the credentials. When
 * the dialog of a finished install closes, `onInstalled` tells the page, so it can open the right
 * tab.
 */

export default function AppManageWizard({ app, onChanged, onInstalled }: {
    app: IApp;
    /** Called after an install or an update. */
    onChanged: () => void;
    /** Called only after an install, when its dialog closes. */
    onInstalled?: () => void;
}) {
    const appId = getHid(app._hid);
    const [installOpen, setInstallOpen] = useState(false);
    const installDone = useCallback(() => {
        onChanged();
        onInstalled?.();
    }, [onChanged, onInstalled]);

    if (!app.installed || installOpen) {
        return <AppInstallWizard appId={appId} app={app} onInstalled={installDone} onOpenChange={setInstallOpen} />;
    }
    return <AppUpdateWizard appId={appId} app={app} onUpdated={onChanged} />;
}
