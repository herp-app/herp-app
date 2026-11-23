import type { IMenu } from "herp-types";
import { Button, Icon, Tooltip } from "herp-ui";
import SectionHeaderActions from "../../ui/section/SectionHeaderActions";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { useT } from "../translation/Translation";
import WorkflowActionButton from "./WorkflowActionButton";

type Props = {
    /** Populated menu actions (references resolved by the form/display resolver). */
    actions: IMenu[] | undefined;
    /** The record currently rendered. Passed to edit/display actions so they
     *  carry the contentId and can switch between this record's form/display. */
    contentId?: string;
    /** Render the buttons inline instead of portaling into the section header.
     *  FormSection composes them with its Save buttons, so it needs them inline. */
    inline?: boolean;
}

/**
 * @file Section-header actions for Forms and Displays, herp-ui text Buttons with their icon. Mirrors
 * the table's `ViewActions`, but passes the current `contentId` to each action so an
 * `edit`/`display` arm switches between this record's form and display. An action that needs a saved
 * record stays focusable while disabled, so its tooltip says why.
 */
export default function HeaderActions(props: Props) {
    const { actions, contentId, inline } = props;

    if (!actions || actions.length === 0) {
        return null;
    }

    const buttons = actions.map((action, i) => {
        // Defensive: if the action is still a hid string (populate didn't
        // resolve it), skip — there's nothing meaningful to render.
        if (!action || typeof action !== "object" || !action._hid) {
            return null;
        }
        return <HeaderActionButton
            action={action}
            contentId={contentId}
            key={String(action._hid) || i}
        />;
    });

    if (inline) {
        return <>{buttons}</>;
    }

    return <SectionHeaderActions>{buttons}</SectionHeaderActions>;
}


type HeaderActionButtonProps = {
    action: IMenu;
    contentId?: string;
}

export function HeaderActionButton(props: HeaderActionButtonProps) {
    const t = useT();
    const { action, contentId } = props;
    const { go } = useTabNavigate();

    // Workflow trigger arm: self-contained button (record explicitly from
    // the host section, live run status inline).
    if (action.action?.workflow) {
        return <WorkflowActionButton action={action} contentId={contentId} />;
    }

    // edit/display arms need a record to act on. In a form's create mode there
    // is no contentId yet, so disable rather than navigate to an empty record.
    const needsContent = Boolean(action.action?.edit || action.action?.display);
    const disabled = needsContent && !contentId;

    return <Tooltip title={disabled ? t("Save the record first") : ""}>
        <Button
            startIcon={action.icon ? <Icon name={action.icon} size="md" /> : undefined}
            disabled={disabled}
            focusableWhenDisabled
            onClick={() => { go(action, contentId ? { _hid: contentId } : undefined); }}
        >
            {t(action.label)}
        </Button>
    </Tooltip>;
}
