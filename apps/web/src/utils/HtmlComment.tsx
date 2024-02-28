import {useEffect, useRef} from 'react';

type Props = {
    text: string;
}
const HtmlComment = ( props: Props ) => {
    const el = useRef<HTMLDivElement>(null);

    useEffect( () => {
        if (el.current) {
            el.current.outerHTML = `<!-- ${props.text} -->`;
        }
    }, [props.text] );

    return (
        <div ref={el} />
    );
};

export default HtmlComment;