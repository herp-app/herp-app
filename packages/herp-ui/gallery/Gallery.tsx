import * as React from "react";
import { GALLERY_SECTIONS } from "./sections";
import {
    applySettingsToDocument,
    DENSITY_OPTIONS,
    isGalleryDensity,
    isGalleryTheme,
    loadSettings,
    PaneThemeContext,
    saveSettings,
    THEME_OPTIONS,
    type GallerySettings,
    type PaneTheme,
} from "./settings";
import styles from "./Gallery.module.css";

/**
 * @file The herp-ui component gallery, the designer's workspace: a sticky toolbar (section links,
 * theme, density) above every section of `sections/index.ts`. Theme and density go onto <html> as
 * data attributes, exactly as the app sets them; "side by side" renders all sections twice, in a
 * light and a dark pane that carry their own `data-theme`. The choice is remembered per browser.
 */

interface PaneProps {
    theme: PaneTheme;
    /** Side by side: the pane sets its own `data-theme` and names its theme. */
    scoped: boolean;
    /** Only one pane carries the section ids, so the toolbar links have a single target. */
    anchors: boolean;
}

function Pane({ theme, scoped, anchors }: PaneProps) {
    return (
        <PaneThemeContext.Provider value={theme}>
            <div className={styles.pane} data-theme={scoped ? theme : undefined}>
                {scoped && <p className={styles.paneLabel}>{theme === "light" ? "Light" : "Dark"}</p>}
                {GALLERY_SECTIONS.map(({ id, title, component: Section }) => (
                    <section key={id} id={anchors ? id : undefined} className={styles.section}>
                        <h2 className={styles.sectionTitle}>{title}</h2>
                        <Section />
                    </section>
                ))}
            </div>
        </PaneThemeContext.Provider>
    );
}

export function Gallery() {
    const [settings, setSettings] = React.useState<GallerySettings>(loadSettings);

    // A layout effect, so the remembered theme is on <html> before the first paint (no flash).
    React.useLayoutEffect(() => {
        applySettingsToDocument(settings);
    }, [settings]);

    React.useEffect(() => {
        saveSettings(settings);
    }, [settings]);

    const onThemeChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
        const theme = event.target.value;
        if (isGalleryTheme(theme)) {
            setSettings((previous) => ({ ...previous, theme }));
        }
    };

    const onDensityChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
        const density = event.target.value;
        if (isGalleryDensity(density)) {
            setSettings((previous) => ({ ...previous, density }));
        }
    };

    return (
        <>
            <header className={styles.toolbar}>
                <span className={styles.title}>herp-ui gallery</span>
                <nav className={styles.nav} aria-label="Sections">
                    {GALLERY_SECTIONS.map(({ id, title }) => (
                        <a key={id} className={styles.navLink} href={`#${id}`}>{title}</a>
                    ))}
                </nav>
                <div className={styles.settings}>
                    <label className={styles.setting}>
                        <span className={styles.settingLabel}>Theme</span>
                        <select className={styles.select} value={settings.theme} onChange={onThemeChange}>
                            {THEME_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                        </select>
                    </label>
                    <label className={styles.setting}>
                        <span className={styles.settingLabel}>Density</span>
                        <select className={styles.select} value={settings.density} onChange={onDensityChange}>
                            {DENSITY_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                        </select>
                    </label>
                </div>
            </header>
            <main>
                {settings.theme === "split"
                    ? (
                        <div className={styles.split}>
                            <Pane theme="light" scoped anchors />
                            <Pane theme="dark" scoped anchors={false} />
                        </div>
                    )
                    : <Pane theme={settings.theme} scoped={false} anchors />}
            </main>
        </>
    );
}
