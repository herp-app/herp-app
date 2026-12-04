import type { ReactNode } from "react";
import { Button, type ButtonProps } from "herp-ui";
import { Box, Step, StepLabel, Stepper } from "@mui/material";
import { Modal } from "../../../../app/modal/Modal";
import { useT } from "../../../../components/translation/Translation";

/**
 * @file The frame the install wizard, the two update wizards and the wizard that switches on
 * features share: the button that opens the wizard (left out when the host opens it itself), its
 * dialog and the stepper at the top. Each wizard puts its own steps inside.
 */

export default function WizardShell({
    buttonLabel, buttonIcon, buttonProps, hideButton = false, title, open, onOpen, onClose, locked, steps, activeStep, children,
}: {
    /** The text of the button that opens the wizard. */
    buttonLabel: string;
    buttonIcon: ReactNode;
    /** How the button looks, when it is not the plain text button. */
    buttonProps?: Pick<ButtonProps, "variant" | "color">;
    /** Leave the button out, when the host opens the wizard itself. */
    hideButton?: boolean;
    /** The title of the dialog. */
    title: string;
    open: boolean;
    onOpen: () => void;
    onClose: () => void;
    /** True while the run is on its way. Then nothing closes the dialog. */
    locked: boolean;
    /** The labels of the steps. They are translated here. */
    steps: Array<string>;
    activeStep: number;
    children: ReactNode;
}) {
    const t = useT();
    return (
        <>
            {!hideButton && (
                <Button size="small" {...buttonProps} startIcon={buttonIcon} onClick={onOpen}>
                    {buttonLabel}
                </Button>
            )}

            {/* The dialog shows a running process. A click on the backdrop never closes it, and
                while the run is on its way the X, Escape and the breadcrumbs do not close it either. */}
            <Modal open={open} label={title} size="md" onClose={onClose} closeOnBackdrop={false} canClose={() => !locked} showApply={false}>
                <Box sx={{ p: 2 }}>
                    <Stepper activeStep={activeStep} sx={{ mb: 3 }}>
                        {steps.map((label) => <Step key={label}><StepLabel>{t(label)}</StepLabel></Step>)}
                    </Stepper>
                    {children}
                </Box>
            </Modal>
        </>
    );
}
