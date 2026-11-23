import { useCallback, useRef, useState, type ReactNode } from "react";
import { Text } from "herp-ui";
import { Box } from "@mui/material";
import { Modal } from "../../../../../../app/modal/Modal";
import FieldMigrationDecisionRow from "./FieldMigrationDecisionRow";
import { type DraftFieldMigration } from "./types";
import u from "../../../../../../ui/layout/utils.module.css";

/**
 * Save-gate controller for field data-migration decisions. `request(drafts)` opens a blocking review
 * modal listing every detected mutation and resolves once the user confirms (→ the decided drafts)
 * or cancels (→ 'cancel'). Reusable across every save entry point (DesignerSaveModal, FieldEditHost)
 * because all field edits converge on one save flow. Mirrors the existing awaited-promise `onError`
 * pattern. Render `reviewNode` somewhere in the host.
 *
 * The drafts come back, not the wire decisions the API receives: one choice — making the field
 * optional instead of filling anything — is resolved before the save and never becomes a decision at
 * all, and the save flow has to be able to see it.
 */
export function useFieldMigrationDecisions(): {
    request: (drafts: Array<DraftFieldMigration>) => Promise<Array<DraftFieldMigration> | "cancel">;
    reviewNode: ReactNode;
} {
    const [open, setOpen] = useState(false);
    const [drafts, setDrafts] = useState<Array<DraftFieldMigration>>([]);
    const resolveRef = useRef<((result: Array<DraftFieldMigration> | "cancel") => void) | null>(null);

    const request = useCallback((next: Array<DraftFieldMigration>) => {
        return new Promise<Array<DraftFieldMigration> | "cancel">((resolve) => {
            resolveRef.current = resolve;
            setDrafts(next);
            setOpen(true);
        });
    }, []);

    const settle = useCallback((result: Array<DraftFieldMigration> | "cancel") => {
        setOpen(false);
        resolveRef.current?.(result);
        resolveRef.current = null;
    }, []);

    const confirm = useCallback(() => {
        setDrafts((current) => {
            settle(current);
            return current;
        });
    }, [settle]);

    const cancel = useCallback(() => settle("cancel"), [settle]);

    const updateDraft = useCallback((index: number, next: DraftFieldMigration) => {
        setDrafts((prev) => prev.map((draft, i) => (i === index ? next : draft)));
    }, []);

    const reviewNode = (
        <Modal open={open} label="Review data migrations" size="md" onApply={confirm} onClose={cancel} applyLabel="Apply & save">
            <Box sx={{ p: 1 }}>
                <Text className={u.mb1} variant="body2">
                    These field changes affect stored data. Choose what happens to existing records, then save.
                </Text>
                {drafts.map((draft, index) => (
                    <FieldMigrationDecisionRow key={`${draft._fieldHid}:${draft.kind}:${index}`} draft={draft} onChange={(next) => updateDraft(index, next)} />
                ))}
            </Box>
        </Modal>
    );

    return { request, reviewNode };
}
