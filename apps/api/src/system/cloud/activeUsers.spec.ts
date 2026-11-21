import Mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { countActiveUsers } from './activeUsers.js';

/**
 * @file The billable users the herp Cloud entitlement refresh reports: people, without app users,
 * technical users (the api key holders of shops and other servers) and deleted ones.
 */

describe('countActiveUsers', () => {
    let mongoServer: MongoMemoryServer;

    beforeAll(async () => {
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
    });

    afterEach(async () => {
        await Mongoose.connection.collection('system__users').deleteMany({});
    });

    afterAll(async () => {
        await Mongoose.disconnect();
        await mongoServer.stop();
    });

    it('counts the people of the installation, not app users, technical users or deleted ones', async () => {
        await Mongoose.connection.collection('system__users').insertMany([
            { username: 'vera', userType: ['human'] },
            { username: 'hans', userType: ['human'] },
            // Created before userType existed: a person.
            { username: 'olga' },
            { username: 'calculator', userType: ['app'] },
            { username: 'hybrid', userType: ['human', 'app'] },
            { username: 'webshop', userType: ['technical'] },
            { username: 'gone', userType: ['human'], deleted: true },
            { username: 'kept', userType: ['human'], deleted: false },
        ]);

        expect(await countActiveUsers()).toBe(4);
    });

    it('is zero without users', async () => {
        expect(await countActiveUsers()).toBe(0);
    });
});
