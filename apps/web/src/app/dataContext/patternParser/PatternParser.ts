import Pattern from "./Pattern";
import ContextPattern from "./patterns/ContextPattern";
import DatePattern from "./patterns/DatePattern";
import DependingPattern from "./patterns/DependingPattern";
import TextPattern from "./patterns/TextPattern";

export default class PatternParser {

    private _patterns = [
        ContextPattern,
        DependingPattern,
        DatePattern,
    ];
    private _resolved: Array<Pattern> = []; 

    hasPattern(input: string) {
        return input.match(/\{\{(.*?)\}\}/g);
    }
  
    parse(input: string): Pattern[] {
        this._resolved = [];

        const startFragments = input.split(/\{\{/g);
        for (const startFragment of startFragments) {
            const endFragments = startFragment.split(/\}\}/g);
            for (const endFragment of endFragments) {
                this._parseFragment(endFragment);
            }
        }

        
        return this._resolved;
    }

    private _parseFragment(input: string) {
        let matched  = false;
        for (const pattern of this._patterns) {
            const matches = input.match(pattern.wrapperMatcher);
            if (matches) {
                matched = true;
                for (const match of matches) {
                    this._resolved.push(new pattern(match));
                }
            }
        }

        if (!matched) {
            this._resolved.push(new TextPattern(input));
        }
    }
}
