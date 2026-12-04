import type { AlertSeverity } from "herp-ui";
import { Alert, List, ListItem } from "herp-ui";
import { refusalOf } from "./appErrors";
import styles from "./AppRefusal.module.css";

/**
 * @file The alert that shows why the server refused a review or a run of an app. The lead of the
 * wizard comes first, then the head of the server's message, then each problem the message lists
 * as its own list item. A message without such problems reads as one text after the lead.
 */

export default function AppRefusal({ severity, lead, message }: {
    severity: AlertSeverity;
    /** The text before the server's reason, already translated, such as "Installation not possible.". */
    lead?: string;
    /** The server's message. Its "\n- " lines become the list. */
    message: string;
}) {
    const { head, lines } = refusalOf(message);
    return (
        <Alert severity={severity}>
            {/* One text node, so the lead and the head read as one sentence. */}
            {lead ? `${lead} ${head}` : head}
            {lines.length > 0 && (
                <List dense disablePadding className={styles.lines}>
                    {lines.map((line, index) => <ListItem key={index} className={styles.line}>{line}</ListItem>)}
                </List>
            )}
        </Alert>
    );
}
