import { useCallback, useMemo, useState } from "react";
import { Alert, Button, Stack, Text, ToggleGroup } from "herp-ui";
import { useT, type InputWidgetProps } from "herp-widget";
import { describeMountPath, mountNodeAt, mountsToText, parseMountsText, type MountNodeKind, type UnnamedTitle } from "../mounts/mountTree.js";
import type { IMountChild } from "../types.js";
import JsonView from "./JsonView.js";
import NodeEditor from "./NodeEditor.js";
import TreeView from "./TreeView.js";
import { ancestorKeysOf } from "./treeOps.js";
import styles from "./MountTree.module.css";

/**
 * @file The folder editor of the WebDAV app's settings: the input widget of the setting "Folders",
 * whose value is the JSON text of the folder list. The tree view builds it folder by folder, with
 * pickers that resolve entities and fields from the herp configuration; the JSON view shows the
 * whole list to copy or paste. Every change is written back as indented JSON (no folders: no value).
 * A stored text that is no JSON or holds a malformed folder opens in the JSON view. The problems of
 * the tree are listed below it, and a click leads to the folder. The tree starts folded to its top
 * level; choosing a folder (in the tree, by adding, or from the problem list) opens the folders
 * above it, and the open folders stay open when the view changes. A copied folder stays here until
 * the next copy, across both views; its JSON also goes to the system clipboard where the browser
 * allows it, so it can be pasted into a JSON field too.
 */

type View = "tree" | "json";

export default function MountTreeInput(props: InputWidgetProps<string>) {
    const { onChange, path } = props;
    const t = useT();
    const text = typeof props.value === "string" ? props.value : null;
    const parsed = useMemo(() => parseMountsText(text), [text]);
    const broken = !!parsed.syntaxError || parsed.problems.some((problem) => problem.severity === "error");
    const [view, setView] = useState<View>(broken ? "json" : "tree");
    const [selected, setSelected] = useState<Array<number> | null>(null);
    const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
    const [copied, setCopied] = useState<IMountChild | null>(null);

    const select = useCallback((path: Array<number> | null) => {
        setSelected(path);
        if (path) {
            setOpen((current) => {
                const ancestors = ancestorKeysOf(path);
                return ancestors.every((key) => current.has(key)) ? current : new Set([...current, ...ancestors]);
            });
        }
    }, []);

    const copy = useCallback((node: IMountChild) => {
        setCopied(node);
        // Best effort: without a secure context or permission the browser has no clipboard to write.
        navigator.clipboard?.writeText(JSON.stringify(node, null, 2)).catch(() => undefined);
    }, []);

    const write = useCallback((mounts: ReadonlyArray<IMountChild>) => onChange(mountsToText(mounts), path), [onChange, path]);
    const unnamed = useCallback<UnnamedTitle>((kind: MountNodeKind) => t(kind === "loop" ? "Loop" : "Folder"), [t]);
    const chosen = selected && mountNodeAt(parsed.mounts, selected) ? selected : null;

    return (
        <Stack spacing={2}>
            <ToggleGroup<View>
                size="small"
                value={view}
                onValueChange={setView}
                options={[
                    { value: "tree", label: t("Tree"), icon: "account_tree" },
                    { value: "json", label: t("JSON"), icon: "data_object" },
                ]}
            />
            {view === "json" && <JsonView text={text} unnamed={unnamed} onApply={write} />}
            {view === "tree" && broken && (
                <Alert severity="error">{t("These folders cannot be shown as a tree. Correct them in the JSON view.")}</Alert>
            )}
            {view === "tree" && !broken && (
                <div className={styles.layout}>
                    <TreeView
                        mounts={parsed.mounts}
                        problems={parsed.problems}
                        selected={chosen}
                        open={open}
                        unnamed={unnamed}
                        copied={copied}
                        onCopy={copy}
                        onSelect={select}
                        onOpenChange={setOpen}
                        onChange={write}
                    />
                    {chosen && <NodeEditor mounts={parsed.mounts} path={chosen} onChange={write} />}
                </div>
            )}
            {parsed.problems.length > 0 && (
                <Alert severity={broken ? "error" : "warning"}>
                    <Stack spacing={0.5}>
                        <Text variant="body">{t("File managers do not see these folders until they are complete:")}</Text>
                        {parsed.problems.map((problem, index) => (
                            <div key={index}>
                                <Button
                                    variant="text"
                                    size="small"
                                    onClick={() => {
                                        setView("tree");
                                        select(problem.path);
                                    }}
                                >
                                    {`${describeMountPath(parsed.mounts, problem.path, unnamed)}: ${t(problem.message, problem.replace)}`}
                                </Button>
                            </div>
                        ))}
                    </Stack>
                </Alert>
            )}
        </Stack>
    );
}
