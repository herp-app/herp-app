import type { ILayoutStyles } from "herp-types";

export function getSxProps(style?: ILayoutStyles) {
    if (!style) {
        return undefined;
    }
    return {
        marginTop: !isNaN(Number(style?.marginTop)) ? Number(style?.marginTop) : style.marginTop,
        marginBottom: !isNaN(Number(style?.marginBottom)) ? Number(style?.marginBottom) : style.marginBottom,
        justifyContent: style.justifyContent,
        flexBasis: style.flexBasis ? style.flexBasis + " !important" : undefined,
        flexGrow: !isNaN(Number(style.flexGrow)) ? style.flexGrow + " !important" : undefined,
    }
}