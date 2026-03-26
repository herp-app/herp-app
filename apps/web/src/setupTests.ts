// add some helpful assertions
// import 'jest-dom/extend-expect'

// this is basically: afterEach(cleanup)
import '@testing-library/jest-dom'
import * as Translation from '../src/components/translation/Translation';

beforeEach(async () => {
    jest.spyOn(Translation, 'TranslationLoader').mockImplementation((props) => props.children);
    jest.spyOn(Translation, 'TranslationProvider').mockImplementation((props: any) => props.children);
    jest.spyOn(Translation, "t").mockImplementation((input) => input);
    jest.spyOn(Translation, "useT").mockImplementation(() => (input: string) => input);
});
