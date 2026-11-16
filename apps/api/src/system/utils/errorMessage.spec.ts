import { errorMessage } from './errorMessage.js';

/**
 * @file Tests the text that is shown for a caught value: the message of an Error, or the value as
 * text when something else was thrown.
 */

describe('errorMessage', () => {
    it('takes the message of an Error', () => {
        expect(errorMessage(new Error('disk full'))).toBe('disk full');
    });

    it('takes the message of a subclass of Error', () => {
        expect(errorMessage(new TypeError('not a number'))).toBe('not a number');
    });

    it('turns any other thrown value into text', () => {
        expect(errorMessage('plain text')).toBe('plain text');
        expect(errorMessage(404)).toBe('404');
        expect(errorMessage(undefined)).toBe('undefined');
    });
});
