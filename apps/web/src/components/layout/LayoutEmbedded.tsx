import type { ILayoutEmbedded } from "herp-types";
import { ClickAwayListener, Skeleton } from "@mui/material";
import { Box } from "@mui/system";
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState} from "react";
import useConfiguration from "../../utils/useConfiguration";
import { useFormOnChange, useFormCollaborationId, useFormInitialValues } from "../forms/formContext/FormContext";
import HtmlComment from "../../utils/HtmlComment";
import { useSharedDocumentVersion } from "../../utils/sharedDocumentVersionContext";

type MessageDataChange = {type: "changeHeight", height: number, };

function useCombinedRefs<T>(...refs: React.Ref<T | undefined>[]) {
    const targetRef = useRef(null);
  
    useEffect(() => {
      refs.forEach(ref => {
        if (!ref) return;
  
        if (typeof ref === 'function') {
            ref(targetRef.current);
        } else {
            //@ts-ignore
            ref.current = targetRef.current
        }
      })
    }, [refs])
  
    return targetRef
  }


type Props = {
    configurationId: string;
}

export default forwardRef(function LayoutEmbedded(props: Props, ref: React.Ref<HTMLIFrameElement>) {
    const {configurationId} = props;
    const {data: configuration} = useConfiguration<ILayoutEmbedded>('/layouts/embedded/' + configurationId);
    const innerRef = useRef<HTMLIFrameElement>(null);
    const refs = useCombinedRefs<HTMLIFrameElement>(innerRef, ref);
    const [iframeHeight, setiFrameHeight] = useState("75vh");

    // Build a query out of contexts information to append to the url
    const collaborationId = useFormCollaborationId();
    const { _hid: contentId } = useFormInitialValues();
    const query = useMemo(() => {
        let queryParts: Array<string> = [];
        if (collaborationId) {
            queryParts.push("collaborationId=" + collaborationId);
        }

        if (contentId) {
            queryParts.push("contentId=" + contentId);
        }

        if (queryParts.length >= 0) {
            return "?" + queryParts.join("&");
        }

        return "";
    }, [collaborationId, contentId]);


    const getSharedDocumentVersion = useSharedDocumentVersion();

    const handleFormChange = useCallback((state: Parameters<Parameters<typeof useFormOnChange>[0]>[0]) => {
        if (innerRef.current !== null) {
            const collaborationVersion = getSharedDocumentVersion();
            innerRef.current?.contentWindow?.postMessage({
                event: "formChange",
                type: "event",
                id: configurationId,
                payload: { formState: state, collaborationVersion },
            }, "*");
        }
    }, [configurationId, getSharedDocumentVersion]);

    useFormOnChange(handleFormChange);

    // Receive Messages
    useEffect(() => {
        const messageListener = ( message: MessageEvent<MessageDataChange>) => {
            if (message.source !== innerRef.current?.contentWindow) {
                return; // Skip message from other iframes in this event listener
            }

            if (message.data.type === "changeHeight") {
                setiFrameHeight(message.data.height + "px");
            }
        }

        window.addEventListener("message", messageListener);

        return () => {
            window.removeEventListener("message", messageListener);
        }
    }, []);


    if (!configuration) {
        return <Skeleton variant="rectangular" width="100%" height="100%" />
    }

    const handleClickAway = () => {
        if (innerRef.current !== null) {
            innerRef.current?.contentWindow?.postMessage({event: "blur", type: "event", id: configurationId}, "*");
        }
    };



    console.log("LAyout Embedded", configuration);
    return <ClickAwayListener onClickAway={handleClickAway}>
        <Box
            sx={{
                "iframe": {
                    width: "100%",
                    border: 0,
                    height: iframeHeight,
                }
            }}
        >
            <HtmlComment text={`ELEMENT: LayoutEmbedded: ${configuration._hid}`} />
            {configuration.embeddedType?.microservice?.microservice?.name && <iframe
                src={`/services/${configuration.embeddedType.microservice.microservice.name.replace(/\./g, "-")}/ui${configuration.embeddedType.microservice.endpoint}${query}`}
                title={configuration.name}
                frameBorder={0}
                ref={refs}
            />}
        </Box>
    </ClickAwayListener>
})