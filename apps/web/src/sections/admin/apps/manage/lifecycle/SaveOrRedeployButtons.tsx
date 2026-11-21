import type { SaveMode } from "./useSaveOrRedeploy";
import { LoadingButton } from "@mui/lab";
import { useT } from "../../../../../components/translation/Translation";

/**
 * @file The two buttons of a dialog whose setting takes effect at the next redeploy: "Save" and
 * "Save & redeploy". They belong to useSaveOrRedeploy. The dialog lays them out.
 */

export default function SaveOrRedeployButtons({ busy, onSave }: {
    /** The button whose save is on its way. Both buttons are off while one is busy. */
    busy?: SaveMode;
    onSave: (mode: SaveMode) => void;
}) {
    const t = useT();
    return (
        <>
            <LoadingButton
                variant="outlined"
                loading={busy === "save"}
                disabled={busy !== undefined}
                onClick={() => onSave("save")}
            >
                {t("Save")}
            </LoadingButton>
            <LoadingButton
                variant="contained"
                loading={busy === "saveRedeploy"}
                disabled={busy !== undefined}
                onClick={() => onSave("saveRedeploy")}
            >
                {t("Save & redeploy")}
            </LoadingButton>
        </>
    );
}
