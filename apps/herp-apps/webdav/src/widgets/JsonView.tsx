import { useState } from "react";
import { Alert, Button, Stack, Text, TextField } from "herp-ui";
import { useT } from "herp-widget";
import { describeMountPath, mountsToText, parseMountsText, type IMountProblem, type IParsedMounts, type UnnamedTitle } from "../mounts/mountTree.js";
import type { IMountConfig } from "../types.js";
import styles from "./MountTree.module.css";

/**
 * @file The JSON view of the folder editor: the whole folder list as text, to copy it or to paste
 * folders in (also the old `app` block of config.json or a single folder). "Apply" takes the text only
 * when it is JSON without a malformed folder, writes it indented and keeps it in the field; else it
 * says why and takes nothing. Incomplete folders are taken and shown in the problem list.
 */

export interface IJsonViewProps {
    text: string | null;
    unnamed: UnnamedTitle;
    onApply: (mounts: ReadonlyArray<IMountConfig>) => void;
}

export default function JsonView({ text, unnamed, onApply }: IJsonViewProps) {
    const t = useT();
    const [draft, setDraft] = useState(text ?? "");
    const [refused, setRefused] = useState<{ parsed: IParsedMounts; errors: Array<IMountProblem> } | null>(null);

    const apply = () => {
        const parsed = parseMountsText(draft);
        const errors = parsed.problems.filter((problem) => problem.severity === "error");
        if (parsed.syntaxError || errors.length) {
            setRefused({ parsed, errors });
            return;
        }
        setRefused(null);
        setDraft(mountsToText(parsed.mounts) ?? "");
        onApply(parsed.mounts);
    };
    const discard = () => {
        setDraft(text ?? "");
        setRefused(null);
    };

    return (
        <Stack spacing={1}>
            <TextField
                multiline
                rows={16}
                autoResize
                maxRows={40}
                label={t("Folders as JSON")}
                value={draft}
                helperText={t("A list of folders. Pasting the old app block of config.json or a single folder works too.")}
                onValueChange={setDraft}
            />
            {refused && (
                <Alert severity="error">
                    {refused.parsed.syntaxError
                        ? t(refused.parsed.syntaxError.message, refused.parsed.syntaxError.replace)
                        : (
                            <Stack spacing={0.5}>
                                <Text variant="body">{t("Nothing was taken. These folders are malformed:")}</Text>
                                {refused.errors.map((problem, index) => (
                                    <Text key={index} variant="body">
                                        {`${describeMountPath(refused.parsed.mounts, problem.path, unnamed)}: ${t(problem.message, problem.replace)}`}
                                    </Text>
                                ))}
                            </Stack>
                        )}
                </Alert>
            )}
            <div className={styles.buttons}>
                <Button variant="contained" size="small" onClick={apply}>{t("Apply")}</Button>
                <Button variant="text" size="small" onClick={discard}>{t("Discard changes")}</Button>
            </div>
        </Stack>
    );
}
