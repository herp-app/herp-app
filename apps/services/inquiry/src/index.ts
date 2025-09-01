import HerpService, { HerpServiceUiAddon } from "herp-service";
import * as Path from 'path';
// normal API routes.  See the @fastify/nextjs documentation for details.
import FastifyNext from '@fastify/nextjs';

interface IServiceInquiryConfiguration {

}

export interface IConfiguration {
    services: Array<IServiceInquiryConfiguration>;
}

const serviceInformation = {
  _hid: "Microservice.637358da112a811d29f107d7",
  name: "inquiry.herp.app",
  label: "Inquiry Manager",
  description: "A service that handles all logic for inquiries",
  bundle: "Bundle.6179165c20b32aa362bfba11",
  type: "microservice",
  version: "1.0.0",
  endpoints: [],
}

const installData = {
  permissions: [
    {
      label: "Ordermanagement",
      type: "allow",
      schema: "Content__ordermanagement",
      actions: ["all"],
    },
    {
      label: "Masterdata",
      type: "allow",
      schema: "Content__masterdata",
      actions: ["read"],
    },
    {
      label: "Users",
      type: "allow",
      schema: "Content__system__users",
      actions: ["read"],
    },
    {
      label: "Form Collaboration",
      type: "allow",
      schema: "formCollaboration",
      actions: ["read"],
    },
  ],
  configurations: [
    {
        _hid: "LayoutEmbedded.637358b057c5f2bbbd4c60ab",
        type: "layoutEmbedded",
        bundle: "Bundle.6179165c20b32aa362bfba11",
        name: "inquiryActions",
        label: "Inquiry Actions",
        description: "Trigger actions for inquiries",
        embeddedType: {
            microservice: {
                microservice: "Microservice.637358da112a811d29f107d7",
                endpoint: "ui/actions",
            }
        }
    },
  ]
}

const service = new HerpService(serviceInformation, installData, {
  configurationPath: Path.join(import.meta.dirname, '../configuration/config.json'),
});




const start = async () => {
  console.log("Go for addon");
  await service.addon(new HerpServiceUiAddon());

  
  console.log("Addon done");

  console.log("Start fastify");
  try {
    console.log('Fastify plugins ready');
    await service.service.start();
    console.log('Fastify started');
  } catch (err) {
    console.error('Fehler beim Starten des Servers:', err);
  }
};
start();
