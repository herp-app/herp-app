import { Box } from "@mui/material";
import { useEffect, useRef, useState } from "react";

const regex = /(auto|scroll)/;

const style = (node: Element, prop: any) =>
  getComputedStyle(node, null).getPropertyValue(prop);

const scroll = (node: Element) =>
  regex.test(
    style(node, "overflow") +
    style(node, "overflow-y") +
    style(node, "overflow-x"));

const scrollparent = (node: Element): Element =>
  !node || node===document.body
  ? document.body
  : scroll(node)
    ? node
    //@ts-ignore
    : scrollparent(node.parentNode);


type Props = {
    children: React.ReactNode;
    enable: boolean;
};

export default function LayoutFixToTop(props: Props) {

    return <FixToTop {...props} />
}

function FixToTop(props: Props) {
    const {children, enable} = props;
    const elem = useRef<HTMLDivElement>(null);
    const [top, setTop] = useState<number>();
    const [bottom, setBottom] = useState<number>();
    const [width, setWidth] = useState<number>();

    useEffect(() => {
        if (!enable) return;
        if (!elem.current) return;

        const scrollContainer = scrollparent(elem.current);

        const listener = () => {
            if (!elem.current) return;

            const parentBounding = scrollContainer.getBoundingClientRect();
            const gap = Math.round(elem.current.getBoundingClientRect().top - parentBounding.top);
            if (gap <= 0) {
                setTop(parentBounding.top);
                // Pin the bottom to the scroll container, not the viewport:
                // `position: fixed; bottom: 0` reaches the viewport bottom, which
                // overflows a smaller/centered container (e.g. a modal) and
                // covers its action bar. Full-viewport containers (document.body
                // in a tab pane) yield 0, preserving the previous behaviour.
                setBottom(Math.max(0, window.innerHeight - parentBounding.bottom));
                setWidth(elem.current.getBoundingClientRect().width);
                return;
            }
            setTop(undefined);
        }

        scrollContainer.addEventListener('scroll', listener);

        return () => scrollContainer.removeEventListener('scroll', listener);
    });

    if (!enable) {
        return <>{children}</>;
    }


    return <Box ref={elem}>
        <Box
            sx={{
                ...top && top >= 0 ? {
                    position: "fixed",
                    top,
                    width,
                    bottom: bottom ?? 0,
                    overflowY: "auto",
                } : {}
            }}
        >
            {children}
        </Box>
    </Box>
}