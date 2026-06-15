import {vi} from 'vitest';

export default {
    defaults: {headers: {common: {Authorization: "some"}}},
    get: vi.fn((url) => {
        if (url === '/something') {
            return Promise.resolve({
                data: {
                    _id: "faaaa",
                    email:"admin@example.com",
                    password: "asdfasdf",
                  }
            });
        }
    }),
    post: vi.fn((url) => {
        if (url === '/something') {
            return Promise.resolve({
                data: 'data'
            });
        }
        if (url === '/something2') {
            return Promise.resolve({
                data: 'data2'
            });
        }
    }),
    put: vi.fn((url) => {
        if (url === '/something') {
            return Promise.resolve({
                data: 'data'
            });
        }
        if (url === '/something2') {
            return Promise.resolve({
                data: 'data2'
            });
        }
    }),
    // create: vi.fn(function (): any {
    //     return this;
    // })
};
