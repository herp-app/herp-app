#!/usr/bin/env node

import * as Commander from "commander";
import { option } from "commander";
import penetration from "./penetration";
import fakeContent from "./fakeContent";
import { Types as MongooseTypes} from 'mongoose';

const program = new Commander.Command();

program.command("penetration")
    .description("Bulk url requests to one endpoint. Prints response time after finished")
    .requiredOption('-u, --user <email>', 'E-Mail to authenticate with herp')
    .requiredOption('-p, --password <password>', 'Password to authenticate')
    .requiredOption('-e, --endpoint <path>', 'Endpoint to request')
    .option('-n, --requests <amount>', 'number of requests to fire', "100")
    .option('--url <url>', 'url of the running herp instance', "http://localhost:5050")
    .action(async (options) => {
        await penetration({
             endpoint: options.endpoint,
            password: options.password,
            user: options.user,
            url: options.url,
            requests: Number(options.requests),
        })
      });

program.command("hid")
    .description("Generates a new Hid for manually usage")
    .action(() => {
        const id = new MongooseTypes.ObjectId().toString();
        console.log(id);
  });

program.command("fakeContent")
    .description("Generates fake Content for each required field of an entity")
    .requiredOption('-u, --user <email>', 'E-Mail to authenticate with herp')
    .requiredOption('-p, --password <password>', 'Password to authenticate')
    .requiredOption('-e, --entity <entityHid>', 'HerpID of entity to request')
    .option('-n, --number <amount>', 'number of content entries to create', "10")
    .option('--url <url>', 'url of the running herp instance', "http://localhost:5050")
    .action(async (options) => {
        await fakeContent({
            url: options.url,
            password: options.password,
            user: options.user,
            number: Number(options.number),
            entityHid: options.entity,
        })
      });


    program.parse();