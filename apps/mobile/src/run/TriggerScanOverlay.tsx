import type { IScanTriggerCode } from "herp-types";
import { useCallback } from "react";
import { ALLOW_HTTP } from "../app/appVariant";
import { useLatest } from "../app/useLatest";
import type { CodeReadResult } from "../components/CodeCamera";
import { ScannerFrame } from "../components/ScannerFrame";
import { triggerScanRead } from "./scanRead";

/**
 * @file The home scan button's camera (follow-ups §3): a full-screen QR scanner over home in the
 * shared `ScannerFrame`. A herp scan code is handed to the owner at once, which closes this view and
 * starts the code's workflow through the run flow (no confirmation); a pairing code or any other
 * code shows a hint and scanning goes on (`scanRead.ts`). Scanned text is never opened as a URL.
 * Cancel (and Android back, handled by the owner) closes it.
 */

const QR_ONLY: ["qr"] = ["qr"];

export interface ITriggerScanOverlayProps {
    /** A herp scan code was read: the owner closes the scanner and starts the run. */
    onScanned(code: IScanTriggerCode): void;
    onClose(): void;
}

export function TriggerScanOverlay({ onScanned, onClose }: ITriggerScanOverlayProps) {
    const latest = useLatest({ onScanned, onClose });

    const onCode = useCallback(({ data }: { data: string }): CodeReadResult => {
        const read = triggerScanRead(data, { allowHttp: ALLOW_HTTP });
        if (read.kind === "hint") return { verdict: "skip", label: read.text };
        latest.current.onScanned(read.code);
        return "accept";
    }, [latest]);

    const cancel = useCallback(() => latest.current.onClose(), [latest]);

    return (
        <ScannerFrame
            title="Scan a herp code"
            barcodeTypes={QR_ONLY}
            onCode={onCode}
            purpose="herp codes"
            onCancel={cancel}
        />
    );
}
