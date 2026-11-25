import * as React from "react";
import {
    Autocomplete,
    Button,
    Icon,
    IconButton,
    Menu,
    MenuItem,
    StatusChip,
    Text,
    TextField,
    Tooltip,
} from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./ReferenceProposalSection.module.css";

/**
 * @file Gallery proposal (designer, 2026-11-25): the reference field that picks its record through a
 * window (list, create, edit), 18 fields in the his configuration, e.g. the article of an order
 * position. Today it is a box with the label in its border, the record, and up to three outlined
 * buttons with long texts below. Three drafts from kit parts: A the record in a read-only field with
 * three icon buttons at its end; B the record as a small card with "Change" and a menu; C a search
 * field like every other reference field, with "open the list" and "create" at its end. Each tile
 * shows the field filled and empty; the buttons only cycle sample records (no window here). The
 * first group draws today's field for comparison, from plain markup.
 */

interface Article {
    number: string;
    title: string;
    detail: string;
    status: string;
    color: string;
}

const ARTICLES: ReadonlyArray<Article> = [
    { number: "BP-1042", title: "Flyer A5", detail: "4/4-farbig, 135 g Bilderdruck", status: "Active", color: "green" },
    { number: "BP-0871", title: "Etikett rund 50 mm", detail: "PVC weiß, matt laminiert", status: "Active", color: "green" },
    { number: "BP-0315", title: "Roll-up 85 × 200 cm", detail: "inkl. Tasche", status: "Phase-out", color: "amber" },
];

const label = (article: Article) => `${article.number} · ${article.title}`;

/** Sample state of one field: the chosen article and what the last button did. */
function useSample(initial: Article | null) {
    const [value, setValue] = React.useState<Article | null>(initial);
    const [note, setNote] = React.useState("–");
    const pick = () => {
        const next = ARTICLES[(ARTICLES.indexOf(value ?? ARTICLES[ARTICLES.length - 1]!) + 1) % ARTICLES.length]!;
        setValue(next);
        setNote("Window: list → " + next.number);
    };
    const create = () => setNote("Window: create a new article");
    const edit = () => setNote("Window: edit " + (value?.number ?? ""));
    return { value, setValue, note, pick, create, edit };
}

/** Today: label in the border, the record, three outlined buttons with long texts. */
function Today({ filled }: { filled: boolean }) {
    const sample = useSample(filled ? ARTICLES[0]! : null);
    return (
        <Tile name={filled ? "today · filled" : "today · empty"} note={sample.note}>
            <fieldset className={styles.today}>
                <legend className={styles.todayLegend}>Article *</legend>
                <Text>{sample.value ? label(sample.value) : ""}</Text>
                <div className={styles.todayButtons}>
                    <Button variant="outlined" size="small" startIcon={<Icon name="playlist_add_check" size="md" />} onClick={sample.pick}>
                        {sample.value ? "Select another Article from the list" : "Select Article from the list"}
                    </Button>
                    {sample.value && <Button variant="outlined" size="small" startIcon={<Icon name="edit" size="md" />} onClick={sample.edit}>Edit Article</Button>}
                    <Button variant="outlined" size="small" startIcon={<Icon name="note_add" size="md" />} onClick={sample.create}>Create new Article</Button>
                </div>
            </fieldset>
        </Tile>
    );
}

/** A: the record in a read-only field, the three actions as icon buttons at its end. */
function DraftA({ filled }: { filled: boolean }) {
    const sample = useSample(filled ? ARTICLES[0]! : null);
    return (
        <Tile name={filled ? "A · filled" : "A · empty"} note={sample.note}>
            <TextField
                label="Article"
                required
                readOnly
                value={sample.value ? label(sample.value) : ""}
                placeholder="No article chosen"
                endAdornment={
                    <span className={styles.actions}>
                        <Tooltip title={sample.value ? "Choose another from the list" : "Choose from the list"}>
                            <IconButton size="small" onClick={sample.pick}><Icon name="manage_search" size="md" /></IconButton>
                        </Tooltip>
                        {sample.value && (
                            <Tooltip title="Edit article">
                                <IconButton size="small" onClick={sample.edit}><Icon name="edit" size="md" /></IconButton>
                            </Tooltip>
                        )}
                        <Tooltip title="Create new article">
                            <IconButton size="small" onClick={sample.create}><Icon name="add" size="md" /></IconButton>
                        </Tooltip>
                    </span>
                }
            />
        </Tile>
    );
}

/** B: the record as a small card (title, details, status) with "Change" and a menu. */
function DraftB({ filled }: { filled: boolean }) {
    const sample = useSample(filled ? ARTICLES[0]! : null);
    const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
    return (
        <Tile name={filled ? "B · filled" : "B · empty"} note={sample.note}>
            <div className={styles.field}>
                <Text variant="label" color="muted">Article *</Text>
                {sample.value ? (
                    <div className={styles.card}>
                        <div className={styles.cardText}>
                            <Text variant="bodyStrong">{label(sample.value)}</Text>
                            <Text variant="caption" color="muted">{sample.value.detail}</Text>
                        </div>
                        <StatusChip label={sample.value.status} color={sample.value.color} />
                        <Button size="small" onClick={sample.pick}>Change</Button>
                        <Tooltip title="More">
                            <IconButton size="small" onClick={(event) => setAnchor(event.currentTarget)}><Icon name="more_vert" size="md" /></IconButton>
                        </Tooltip>
                        <Menu open={anchor !== null} anchorEl={anchor} onClose={() => setAnchor(null)} aria-label="Article actions">
                            <MenuItem onClick={() => { setAnchor(null); sample.edit(); }}>Edit article</MenuItem>
                            <MenuItem onClick={() => { setAnchor(null); sample.create(); }}>Create new article</MenuItem>
                        </Menu>
                    </div>
                ) : (
                    <div className={styles.empty}>
                        <Button size="small" variant="outlined" startIcon={<Icon name="manage_search" size="md" />} onClick={sample.pick}>Choose from the list</Button>
                        <Button size="small" startIcon={<Icon name="add" size="md" />} onClick={sample.create}>Create new</Button>
                    </div>
                )}
            </div>
        </Tile>
    );
}

/** C: a search field like every other reference field; the list window and "create" at its end. */
function DraftC({ filled }: { filled: boolean }) {
    const sample = useSample(filled ? ARTICLES[0]! : null);
    return (
        <Tile name={filled ? "C · filled" : "C · empty"} note={sample.note}>
            <Autocomplete<Article>
                label="Article"
                required
                options={ARTICLES}
                value={sample.value}
                onChange={sample.setValue}
                getOptionLabel={label}
                renderOption={(article) => (
                    <span className={styles.option}>
                        <Text>{label(article)}</Text>
                        <Text variant="caption" color="muted">{article.detail}</Text>
                    </span>
                )}
                placeholder="Type to search …"
                openLabel="Show suggestions"
                clearLabel="Clear"
                endAdornment={
                    <span className={styles.actions}>
                        <Tooltip title="Open the full list">
                            <IconButton size="small" onClick={sample.pick}><Icon name="manage_search" size="md" /></IconButton>
                        </Tooltip>
                        {sample.value && (
                            <Tooltip title="Edit article">
                                <IconButton size="small" onClick={sample.edit}><Icon name="edit" size="md" /></IconButton>
                            </Tooltip>
                        )}
                        <Tooltip title="Create new article">
                            <IconButton size="small" onClick={sample.create}><Icon name="add" size="md" /></IconButton>
                        </Tooltip>
                    </span>
                }
            />
        </Tile>
    );
}

export function ReferenceProposalSection() {
    return (
        <>
            <TileGroup title="Today (for comparison)">
                <TileGrid>
                    <Today filled />
                    <Today filled={false} />
                </TileGrid>
            </TileGroup>
            <TileGroup title="A · read-only field, icon actions at the end">
                <TileGrid>
                    <DraftA filled />
                    <DraftA filled={false} />
                </TileGrid>
            </TileGroup>
            <TileGroup title="B · record card, Change and a menu">
                <TileGrid>
                    <DraftB filled />
                    <DraftB filled={false} />
                </TileGrid>
            </TileGroup>
            <TileGroup title="C · search field like every reference, list and create at the end">
                <TileGrid>
                    <DraftC filled />
                    <DraftC filled={false} />
                </TileGrid>
            </TileGroup>
        </>
    );
}
