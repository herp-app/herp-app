import type { SerializedEditorState} from "lexical";
import type { SerializedNodes } from "./lexicalToHerpStringifier";
import PatternParser from "../../../../app/dataContext/patternParser/PatternParser";
import ContextPattern from "../../../../app/dataContext/patternParser/patterns/ContextPattern";
import DatePattern from "../../../../app/dataContext/patternParser/patterns/DatePattern";


export default function herpStringToLexical(herpString?: string): string {
    const pattern = new PatternParser().parse(herpString || "");
    let state: SerializedEditorState<SerializedNodes>= {
        root: {
            direction:null,
            format:"",
            indent:0,
            type:"root",
            version:1,
            children: [
                {
                    children: [
                        ...pattern.map(p => {
                            switch (p.constructor) {
                                case ContextPattern:
                                    return {
                                        ...p.parameters,
                                        type: "data",
                                        version: 1
                                    }
                                case DatePattern:
                                    return {
                                        ...p.parameters,
                                        type: "date",
                                        version: 1
                                    }

                                default:
                                    return {
                                        detail: 0,
                                        format: 0,
                                        mode: "normal",
                                        style: "",
                                        text: p.parameters.text,
                                        type: "text",
                                        version: 1
                                    }
                            }
                        }),
                    ],
                    direction: "ltr",
                    format: "",
                    indent: 0,
                    type: "paragraph",
                    version: 1
                  }
            ],
        }
    };

    return JSON.stringify(state);
}