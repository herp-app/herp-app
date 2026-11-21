import { useState } from "react";
import Axios from "axios";
import { Tooltip } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import ReplayIcon from "@mui/icons-material/Replay";
import Config from "../../../../../Config";
import T, { useT } from "../../../../../components/translation/Translation";
import { messageOf } from "../../shared/appErrors";

/**
 * @file The button of the lifecycle card that applies the delivered configuration of an app
 * again. It repairs a configuration that was edited by hand.
 */

export default function LifecycleReapply({ appId, onError, onReapplied }: {
    appId: string;
    /** Shows the reason of a failed reapply in the card, or clears it with undefined. */
    onError: (message: string | undefined) => void;
    /** Tells the card whether to show the success message. */
    onReapplied: (reapplied: boolean) => void;
}) {
    const t = useT();
    const [reapplying, setReapplying] = useState(false);

    const reapply = async () => {
        setReapplying(true);
        onReapplied(false);
        onError(undefined);
        try {
            await Axios.post(`${Config.backend_uri}/apps/${appId}/reapply-configuration`);
            onReapplied(true);
        } catch (e) {
            onError(messageOf(e, "Reapply failed"));
        } finally {
            setReapplying(false);
        }
    };

    return (
        <Tooltip title={<T>Puts back what this app delivered, exactly as it was approved — the way back after a local edit went sideways. A changed package is refused; new content goes through an update.</T>}>
            <span>
                <LoadingButton
                    variant="outlined"
                    size="small"
                    startIcon={<ReplayIcon />}
                    loading={reapplying}
                    onClick={reapply}
                >
                    {t("Reapply configuration")}
                </LoadingButton>
            </span>
        </Tooltip>
    );
}
