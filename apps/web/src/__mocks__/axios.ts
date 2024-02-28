export default {
    defaults: {headers: {common: {Authorization: "some"}}},
    get: jest.fn((url) => {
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
    post: jest.fn((url) => {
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
    put: jest.fn((url) => {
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
    // create: jest.fn(function (): any {
    //     return this;
    // })
};
