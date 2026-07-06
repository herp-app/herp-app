// add some helpful assertions
// import 'jest-dom/extend-expect'

// this is basically: afterEach(cleanup)
import '@testing-library/jest-dom'
import * as Translation from '../src/components/translation/Translation';

beforeEach(async () => {
    vi.spyOn(Translation, 'TranslationLoader').mockImplementation((props) => props.children);
    vi.spyOn(Translation, 'TranslationProvider').mockImplementation((props: any) => props.children);
    vi.spyOn(Translation, "t").mockImplementation((input) => input);
    vi.spyOn(Translation, "useT").mockImplementation(() => (input: string) => input);
});
