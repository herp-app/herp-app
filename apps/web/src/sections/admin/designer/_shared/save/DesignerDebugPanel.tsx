import type { ChangeOp, DesignerChange, ResourceType } from './references';
import { Badge, Chip, Collapse, Icon, IconButton, Tab, Tabs, Text, Tooltip } from 'herp-ui';
import { useMemo, useState } from 'react';
import { useChanges } from './DesignerSave';
import { SAVE_ORDER } from './references';
import { useDesignerStore, useStoreSnapshot } from '../field/DesignerStore';
import styles from './DesignerDebugPanel.module.css';

/**
 * @file Dev-only debug panel for DesignerSave. It shows the pending changes,
 * the save plan and tempHid references that no create covers. Built on herp-ui (handover 10.10).
 */

/**
 * Floating dev-only inspector for the surrounding `<DesignerSave>` scope.
 * Shows the EFFECTIVE save plan — what `save()` would actually POST/PUT/
 * DELETE right now — and a save-order preview so you can spot orphan
 * tempHids, stale updates, or a wrong topological order BEFORE hitting
 * the backend.
 *
 * Two sources: field / inputWidget / displayWidget ops come from the
 * DesignerStore's diff (current vs baseline), because that is what save()
 * reads. Other resource types (form, display, layout, element, …) still
 * come from the change-set. The panel shows both side by side, so it matches
 * what save() really does, even when the store rotates parent keys and the
 * change-set does not follow.
 *
 * Render gated by `import.meta.env.DEV` at the call site — zero cost in
 * production builds.
 *
 * Orphan detection: walks each op's `data` for `__tmp_*` strings and
 * cross-references them against the set of pending `kind: 'create'` ops.
 * Strings that aren't covered by any create are flagged. Such payloads
 * cause errors like "PUT /fields/multipleString 400".
 */
export default function DesignerDebugPanel() {
    const changes = useChanges();
    const store = useDesignerStore();
    // Subscribe to store-state changes so the panel refreshes when fields
    // or widgets are written — `snapshot` ref changes whenever state
    // changes (e.g. parent.fields key rotation from a child rename), and
    // including it in the memo dep below forces `storeDiff` to recompute.
    const snapshot = useStoreSnapshot();
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<'changes' | 'plan' | 'orphans'>('changes');

    // The actual save plan: fields/widgets come from the store
    // diff, every other resource type from the change-set. The raw
    // change-set is still shown in the Changes tab for visibility into the
    // push history — and to spot drift between change-set and store.
    const storeDiff = useMemo(() => store?.getDiff() ?? [], [store, snapshot, changes]);
    const effectiveChanges = useMemo(() => {
        const out: DesignerChange[] = [];
        const fieldsWidgetTypes = new Set<ResourceType>(['field', 'inputWidget', 'displayWidget']);
        for (const c of changes) {
            if (!fieldsWidgetTypes.has(c.type)) out.push(c);
        }
        for (const c of storeDiff) out.push(c);
        return out;
    }, [changes, storeDiff]);

    const { byType, orphans, savePlan } = useMemo(() => analyse(effectiveChanges), [effectiveChanges]);
    const totalOps = effectiveChanges.length;
    const orphanCount = orphans.length;

    if (totalOps === 0 && !open) {
        // Always render the button so the user can confirm "nothing pending"
        // — but skip the orange-tag fanfare.
        return <CollapsedButton orphanCount={0} totalOps={0} onClick={() => setOpen(true)} />;
    }

    if (!open) {
        return <CollapsedButton orphanCount={orphanCount} totalOps={totalOps} onClick={() => setOpen(true)} />;
    }

    return (
        <div
            className={styles.panel}
            data-orphans={orphanCount > 0 ? '' : undefined}
            onMouseDown={(e) => e.stopPropagation()}
        >
            <div className={styles.header}>
                <Icon name="bug_report" size="md" />
                <Text className={styles.grow} variant="subtitle2">
                    DesignerSave · {totalOps} pending
                </Text>
                {orphanCount > 0 && (
                    <Tooltip title={`${orphanCount} unresolved tempHid reference${orphanCount === 1 ? '' : 's'}`}>
                        <Chip
                            icon={<Icon name="warning" size="sm" />}
                            label={`${orphanCount} orphan${orphanCount === 1 ? '' : 's'}`}
                            color="error"
                            size="small"
                        />
                    </Tooltip>
                )}
                <IconButton size="small" aria-label="Close" onClick={() => setOpen(false)}>
                    <Icon name="close" size="md" />
                </IconButton>
            </div>
            <Tabs value={tab} onChange={(_, v) => setTab(v as typeof tab)} variant="fullWidth" aria-label="Debug views">
                <Tab label={`Changes (${totalOps})`} value="changes" />
                <Tab label={`Save Plan (${savePlan.length})`} value="plan" />
                <Tab label={`Orphans (${orphanCount})`} value="orphans" />
            </Tabs>
            <div className={styles.body}>
                {tab === 'changes' && <ChangesView byType={byType} orphans={orphans} />}
                {tab === 'plan' && <SavePlanView plan={savePlan} />}
                {tab === 'orphans' && <OrphansView orphans={orphans} />}
            </div>
        </div>
    );
}

function CollapsedButton({
    orphanCount, totalOps, onClick,
}: {
    orphanCount: number;
    totalOps: number;
    onClick: () => void;
}) {
    return (
        <div className={styles.collapsed} onMouseDown={(e) => e.stopPropagation()}>
            <Badge
                badgeContent={orphanCount > 0 ? orphanCount : totalOps}
                color={orphanCount > 0 ? 'error' : 'primary'}
                invisible={totalOps === 0 && orphanCount === 0}
            >
                <Tooltip title="Designer change-set inspector">
                    <IconButton
                        size="small"
                        onClick={onClick}
                        className={styles.collapsedButton}
                        data-orphans={orphanCount > 0 ? '' : undefined}
                    >
                        <Icon name="bug_report" size="md" />
                    </IconButton>
                </Tooltip>
            </Badge>
        </div>
    );
}

// ── Views ─────────────────────────────────────────────────────────────

function ChangesView({
    byType, orphans,
}: {
    byType: Record<ResourceType, DesignerChange[]>;
    orphans: OrphanRef[];
}) {
    const orphanHids = useMemo(() => new Set(orphans.map((o) => o.tempHid)), [orphans]);
    const entries = (Object.entries(byType) as [ResourceType, DesignerChange[]][])
        .filter(([, ops]) => ops.length > 0)
        .sort(([a], [b]) => SAVE_ORDER.indexOf(a) - SAVE_ORDER.indexOf(b));
    if (entries.length === 0) {
        return (
            <Text className={styles.note} variant="body2" color="muted">
                No pending changes.
            </Text>
        );
    }
    return (
        <div className={styles.groups}>
            {entries.map(([type, ops]) => (
                <div key={type} className={styles.group}>
                    <Text className={styles.groupTitle} variant="overline">
                        {type} ({ops.length})
                    </Text>
                    {ops.map((change, i) => (
                        <ChangeRow key={i} change={change} flagOrphan={orphanHids} />
                    ))}
                </div>
            ))}
        </div>
    );
}

function ChangeRow({
    change, flagOrphan,
}: {
    change: DesignerChange;
    flagOrphan: Set<string>;
}) {
    const [open, setOpen] = useState(false);
    const hid = change.op.kind === 'create' ? change.op.tempHid : change.op.hid;
    const isOrphanProducer = flagOrphan.has(hid);
    return (
        <div className={styles.change} data-orphan={isOrphanProducer ? '' : undefined}>
            <button type="button" className={styles.changeHead} aria-expanded={open} onClick={() => setOpen(!open)}>
                <Chip size="small" label={change.op.kind} />
                <span className={styles.mono}>{hid}</span>
            </button>
            <Collapse in={open} unmountOnExit>
                <pre className={styles.json}>
                    {change.op.kind === 'delete' ? '(delete)' : JSON.stringify(change.op.data, null, 2)}
                </pre>
            </Collapse>
        </div>
    );
}

function SavePlanView({ plan }: { plan: PlanStep[] }) {
    if (plan.length === 0) {
        return (
            <Text className={styles.note} variant="body2" color="muted">
                No pending changes — save plan is empty.
            </Text>
        );
    }
    return (
        <div className={styles.list}>
            {plan.map((step, i) => (
                <div key={i} className={styles.step}>
                    <span className={`${styles.mono} ${styles.stepNumber}`}>{i + 1}.</span>
                    <Chip size="small" label={step.method} />
                    <span className={styles.mono}>{step.type} · {step.hid}</span>
                </div>
            ))}
        </div>
    );
}

function OrphansView({ orphans }: { orphans: OrphanRef[] }) {
    if (orphans.length === 0) {
        return (
            <Text className={styles.note} variant="body2" color="muted">
                No unresolved tempHid references — save plan is consistent.
            </Text>
        );
    }
    return (
        <div className={styles.list}>
            {orphans.map((o, i) => (
                <div key={i} className={styles.orphan}>
                    <span className={styles.monoLine}>in <strong>{o.fromType}</strong> · {o.fromHid}</span>
                    <span className={`${styles.monoLine} ${styles.indent}`}>path: {o.path}</span>
                    <span className={`${styles.monoLine} ${styles.indent} ${styles.orphanTarget}`}>→ {o.tempHid} (no create-op)</span>
                </div>
            ))}
        </div>
    );
}

// ── Analysis ──────────────────────────────────────────────────────────

interface OrphanRef {
    fromType: ResourceType;
    fromHid: string;
    path: string;
    tempHid: string;
}

interface PlanStep {
    method: 'POST' | 'PUT' | 'DELETE';
    type: ResourceType;
    hid: string;
}

function analyse(changes: DesignerChange[]): {
    byType: Record<ResourceType, DesignerChange[]>;
    orphans: OrphanRef[];
    savePlan: PlanStep[];
} {
    const byType: Record<ResourceType, DesignerChange[]> = {} as Record<ResourceType, DesignerChange[]>;
    const creates = new Set<string>();
    for (const c of changes) {
        if (!byType[c.type]) byType[c.type] = [];
        byType[c.type].push(c);
        if (c.op.kind === 'create') creates.add(c.op.tempHid);
    }

    const orphans: OrphanRef[] = [];
    for (const change of changes) {
        if (change.op.kind === 'delete') continue;
        const fromHid = change.op.kind === 'create' ? change.op.tempHid : change.op.hid;
        scanForTempHids(change.op.data, '', (path, tempHid) => {
            if (creates.has(tempHid)) return; // has a producer
            orphans.push({ fromType: change.type, fromHid, path, tempHid });
        });
    }

    // Save plan: SAVE_ORDER × { creates first, then updates, then deletes }
    const savePlan: PlanStep[] = [];
    for (const type of SAVE_ORDER) {
        const ops = byType[type] ?? [];
        const orderedKinds: Array<'create' | 'update' | 'delete'> = ['create', 'update', 'delete'];
        for (const kind of orderedKinds) {
            for (const op of ops) {
                if (op.op.kind !== kind) continue;
                const hid = op.op.kind === 'create' ? op.op.tempHid : op.op.hid;
                const method = op.op.kind === 'create' ? 'POST' : op.op.kind === 'update' ? 'PUT' : 'DELETE';
                savePlan.push({ method, type, hid });
            }
        }
    }

    return { byType, orphans, savePlan };
}

function scanForTempHids(
    value: unknown,
    path: string,
    visit: (path: string, tempHid: string) => void,
): void {
    if (typeof value === 'string') {
        if (value.startsWith('__tmp_')) visit(path, value);
        return;
    }
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) scanForTempHids(value[i], `${path}[${i}]`, visit);
        return;
    }
    // Embedded objects: also check their `_hid` for tempHids.
    const obj = value as Record<string, unknown>;
    if (typeof obj._hid === 'string' && obj._hid.startsWith('__tmp_')) {
        visit(`${path}._hid`, obj._hid as string);
    }
    for (const [k, v] of Object.entries(obj)) {
        if (k === '_hid') continue;
        scanForTempHids(v, path ? `${path}.${k}` : k, visit);
    }
}

// Silence unused-warning for ChangeOp re-export (kept for future use).
export type { ChangeOp };
