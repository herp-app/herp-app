import { FlowNode, Icon, StatusChip, type AccentColor } from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./FlowNodeSection.module.css";

/**
 * @file Gallery section of the herp-ui FlowNode (workflow designer node): the node kinds (the kind as the icon's tooltip) with their
 * colours, the states (selected, error, dimmed, comment, long title) and a small flow on canvas
 * ground (proposal, designer 2026-11-20).
 */

const KINDS: ReadonlyArray<{ kind: string; icon: string; color: AccentColor; title: string; detail?: string }> = [
    { kind: "Trigger", icon: "bolt", color: "teal", title: "Asset created", detail: "system/assets" },
    { kind: "Data", icon: "download", color: "primary", title: "Load position", detail: "inquiryPosition" },
    { kind: "Logic", icon: "call_split", color: "amber", title: "Has a product?" },
    { kind: "Calculation", icon: "calculate", color: "green", title: "Calculate" },
    { kind: "App", icon: "image", color: "pink", title: "Generate preview" },
    { kind: "Utility", icon: "tune", color: "secondary", title: "Overwrite the price's result", detail: "currentRef" },
];

/** A setting of a node as a small neutral chip with a gear. */
function Detail({ label }: { label: string }) {
    return <StatusChip label={label} icon={<Icon name="settings" size="sm" />} />;
}

export function FlowNodeSection() {
    return (
        <>
            <TileGroup title="Kinds">
                <TileGrid>
                    {KINDS.map(({ kind, icon, color, title, detail }) => (
                        <Tile key={kind} name={`${kind} (${color})`}>
                            <FlowNode icon={icon} color={color} kind={kind} title={title} details={detail ? <Detail label={detail} /> : undefined} />
                        </Tile>
                    ))}
                </TileGrid>
            </TileGroup>
            <TileGroup title="States">
                <TileGrid>
                    <Tile name="Selected">
                        <FlowNode icon="download" color="primary" kind="Data" title="Load position" details={<Detail label="inquiryPosition" />} selected />
                    </Tile>
                    <Tile name="Error">
                        <FlowNode icon="download" color="primary" kind="Data" title="Load position" error="Choose the entity to load." />
                    </Tile>
                    <Tile name="Dimmed (not reached by the run)">
                        <FlowNode icon="calculate" color="green" kind="Calculation" title="Calculate" dimmed />
                    </Tile>
                    <Tile name="Comment and several settings">
                        <FlowNode
                            icon="send"
                            color="pink"
                            kind="App"
                            title="Send the reply"
                            comment="Only when the mailbox may send."
                            details={<><Detail label="email/mail" /><Detail label="reply-mail" /></>}
                        />
                    </Tile>
                    <Tile name="Long title">
                        <FlowNode icon="call_split" color="amber" kind="Logic" title="Price names a result from the variant or the product?" />
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="A small flow">
                <div className={styles.canvas}>
                    <FlowNode icon="bolt" color="teal" kind="Trigger" title="Inquiry position created or changed" details={<Detail label="inquiryPosition" />} />
                    <span className={styles.link} />
                    <FlowNode icon="download" color="primary" kind="Data" title="Load position" />
                    <span className={styles.link} />
                    <FlowNode icon="call_split" color="amber" kind="Logic" title="Has a product?" />
                    <span className={styles.link} />
                    <FlowNode icon="calculate" color="green" kind="Calculation" title="Calculate" selected />
                </div>
            </TileGroup>
        </>
    );
}
