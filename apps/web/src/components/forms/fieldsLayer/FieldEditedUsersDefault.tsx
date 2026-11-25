import type { IFormFieldState } from "herp-types";
import FieldEditedUsers from "./FieldEditedUsers";
import styles from "./FieldEditedUsersDefault.module.css";

/**
 * @file Wraps an input widget and shows who edited the field in this session (FieldEditedUsers) at
 * its top right, on the label line, inside the field's box, so no clipping container cuts it off.
 */

type Props = {
    editors?: IFormFieldState["edits"];
    children: React.ReactNode;
}

export default function FieldEditedUsersDefaultWrapper (props: Props) {
    const {editors, children} = props;

    return <div className={styles.root}>
        {children}
        <div className={styles.editors}>
            <FieldEditedUsers editors={editors} />
        </div>
    </div>;
}
