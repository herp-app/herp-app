import {useEffect, useRef} from 'react';

type Props = {
    text: string;
}

// React owns the <span> anchor; the comment node lives as a sibling and is
// managed manually. Never write to `outerHTML` on a React-owned node — that
// desyncs the fiber tree and crashes commit teardown with `Node.removeChild`.
const HtmlComment = ( props: Props ) => {
    const anchorRef = useRef<HTMLSpanElement>(null);

    useEffect( () => {
        const anchor = anchorRef.current;
        const parent = anchor?.parentNode;
        if (!anchor || !parent) return;

        const comment = document.createComment(` ${props.text} `);
        parent.insertBefore(comment, anchor);

        return () => {
            comment.parentNode?.removeChild(comment);
        };
    }, [props.text] );

    return (
        <span ref={anchorRef} style={{display: 'none'}} data-html-comment="" />
    );
};

export default HtmlComment;
