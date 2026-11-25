import { Text } from "herp-ui";
import type { DisplayWidgetProps } from "herp-widget";
import styles from "./MailBody.module.css";

/**
 * @file The `mailBody` display widget: a mail's plain-text part with its line
 * breaks, which the core's default string display collapses. The html a mail
 * came with is shown by `mailHtmlBody`, which falls back to this one.
 */

export default function MailBody(props: DisplayWidgetProps<string | null>) {
    const text = typeof props.value === "string" ? props.value : "";
    return <Text component="div" variant="body2" className={styles.text}>{text}</Text>;
}
