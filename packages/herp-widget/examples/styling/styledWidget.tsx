import styles from "./styledWidget.module.css";

/**
 * @file An example widget with a CSS Module of its own: `defineWidgetConfig` bundles the module,
 * scopes its class names to the app and injects it into the host when the widget loads.
 */

export function styledDisplay() {
    return <div className={styles.grid}>styled</div>;
}
