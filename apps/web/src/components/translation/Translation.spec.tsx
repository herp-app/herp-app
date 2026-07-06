import { type Mocked, vi } from 'vitest';
import { render } from '../../../test/util/test-utils';
import Axios from 'axios';
import T, {t, TranslationLoader} from './Translation';

vi.mock('axios');

const axiosMock: Mocked<typeof Axios> = Axios as any;

describe("<TranslationLoader> <T> t()", () => {

    beforeEach(() => {
        axiosMock.get.mockResolvedValue({
            data: {
                strings: {
                    "string": "text",
                    "hello world": "hallo welt",
                    "$from - %to of &count": "$from - %to von &count",
                    "A hello world inside a $t0$": "Ein hallo welt innerhalb einer $t0$",
                }
            },
            status: 200,
        });

        axiosMock.post.mockImplementation(async (url, data, config) => { return data});

        // @ts-ignore - defensive no-op when t was spied on in a prior test
        if (typeof (t as any).mockRestore === 'function') (t as any).mockRestore();
    });


    afterEach(() => {
        axiosMock.get.mockClear();
    });

    it("load translations from backend", async () => {
        // @ts-ignore - defensive no-op when TranslationLoader was spied on in a prior test
        if (typeof (TranslationLoader as any).mockRestore === 'function') (TranslationLoader as any).mockRestore();

        const {findByText} = render(
            <TranslationLoader>
                <>Translatable Content</>
            </TranslationLoader>
        );

        const text = await findByText('Translatable Content');
        expect(text).not.toBeNull();

        expect(axiosMock.get).toHaveBeenCalled();
    });


    it("t() translate a string", async () => {
        const data = t("hello world");
        expect(data).toBe("hallo welt");
    });

    it("t() translate a string with replacement", async () => {
        const data = t("$from - %to of &count", {"$from": 0, "%to": 5, "&count": 30});
        expect(data).toBe("0 - 5 von 30");
    });

    it("t() translate an unknown string", async () => {
        const data = t("Unknown string");
        expect(data).toBe("Unknown string");
        expect(axiosMock.post).toHaveBeenCalled();
    });

    it("<T></T> translate a string", async () => {
        const {findByText} = render(
            <T>hello world</T>
        );

        const text = await findByText('hallo welt');
        expect(text).not.toBeNull();
    });

    it("<T></T> translate a string with replacement", async () => {
        const {findByText} = render(
            <T replace={{"$from": 0, "%to": 5, "&count": 30}}>$from - %to of &count</T>
        );

        const text = await findByText('0 - 5 von 30');
        expect(text).not.toBeNull();
    });


    it("<T></T> translate an unknown string already requested", async () => {
        const {findByText} = render(
            <T>Unknown string</T>
        );

        const text = await findByText('Unknown string');
        expect(text).not.toBe('Unknown string');
        expect(axiosMock.get).not.toHaveBeenCalled();
    });

    it("<T></T> translate an unknown string two not requested already", async () => {
        const {findByText} = render(
            <T>Unknown string two</T>
        );

        const text = await findByText('Unknown string two');
        expect(text).not.toBeNull();
        expect(axiosMock.post).toHaveBeenCalled();
    });

    it("t() translate a string with a subtranslation", async () => {
        const data = t("A hello world inside a {{t(hello world)}}");
        expect(data).toBe("Ein hallo welt innerhalb einer hallo welt");
    });

    it("t() translate a string with given replace in string", async () => {
        const data = t("$from - %to of &count {{r($from,90)}} {{r(%to,100)}} {{r(&count, 200)}}");
        expect(data).toBe("90 - 100 von 200");
    });

    it("t() translate a string with depending conditions", async () => {
        const stringTranslate = "They {{d($count = 1 >> is one;  $count = 2 >> are two; >> are $count)}} {{d($count <= 1 >> entry; >> entries)}}";
        const dat1 = t(stringTranslate, {"$count": 1});
        expect(dat1).toBe("They is one entry");

        const data2 = t(stringTranslate, {"$count": 2});
        expect(data2).toBe("They are two entries");

        const data3 = t(stringTranslate, {"$count": 3});
        expect(data3).toBe("They are 3 entries");
    });

    it("t() translate a string with depending conditions as text", async () => {
        const stringTranslate = "They are riding {{d($text = horse >> a big animal with four legs;  $text = sheep >> a sheep chewing lawn; >> a $text that i don't remember)}}";
        const dat1 = t(stringTranslate, {"$text": "horse"});
        expect(dat1).toBe("They are riding a big animal with four legs");

        const data2 = t(stringTranslate, {"$text": "sheep"});
        expect(data2).toBe("They are riding a sheep chewing lawn");

        const data3 = t(stringTranslate, {"$text": "cow"});
        expect(data3).toBe("They are riding a cow that i don't remember");
    });
});