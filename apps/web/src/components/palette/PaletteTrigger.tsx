import { useAtomValue, useSetAtom } from "jotai";
import { Badge, Icon } from "herp-ui";
import T from "../translation/Translation";
import { paletteOpenAtom } from "../../app/AppContext";
import { paletteNewsAtom } from "./paletteState";
import styles from "./PaletteTrigger.module.css";

/**
 * @file The always-visible search field in the app bar: a button that looks like a search input and
 * opens the command palette, with the keyboard shortcut at its end. Its colours follow the bar
 * (`--herp-color-on-bar` on `--herp-color-bar`), in the light and the dark theme. A pulsing dot on its
 * icon shows that a panel in the palette has something new; it shows only while the palette is closed.
 */

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Always-visible search bar in the AppBar that opens the command palette. */
export default function PaletteTrigger() {
    const setOpen = useSetAtom(paletteOpenAtom);
    const open = useAtomValue(paletteOpenAtom);
    const news = useAtomValue(paletteNewsAtom);

    return (
        <button type="button" className={styles.root} onClick={() => setOpen(true)}>
            {/* The dot on the search icon: a panel in the palette has something new. */}
            <Badge variant="dot" color="primary" pulse invisible={!news || open}>
                <Icon name="search" size="md" />
            </Badge>
            <span className={styles.text}><T>Search…</T></span>
            <kbd className={styles.kbd}>{isMac ? "⌘K" : "Ctrl K"}</kbd>
        </button>
    );
}
