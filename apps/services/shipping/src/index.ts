import { defineService } from "herp-service";
import * as Path from 'path';
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import type { FormCollaboration } from "herp-connect/sdk";

// package.json sits outside rootDir, so it cannot be imported as a module.
const pkg = createRequire(import.meta.url)("../package.json") as { version: string };

interface IServiceInquiryConfiguration {

}

export interface IConfiguration {
    services: Array<IServiceInquiryConfiguration>;
}

interface IShippingForm {
  sender: {
    name: string;
    street: string;
    streetNumber: string;
    zip: string;
    city: string;
  },
  receiver: {
    name: string;
    street: string;
    streetNumber: string;
    zip: string;
    city: string;
  },
  parcelLength: number;
  parcelWidth: number;
  parcelHeight: number;
  parcelWeight: number;
  parcelCosts: number;
}



const __filename = fileURLToPath(import.meta.url);
const __dirname  = Path.dirname(__filename);

const service = defineService<IConfiguration>({
  hid: "Microservice.69142a7f5571cd8f533539a8",
  name: "shipping.herp.app",
  label: "Shipping Manager",
  description: "Manages parcels and calculates shipping costs",
  bundle: "Bundle.691304f599c1f62ba23b1d61",
  version: pkg.version,
  permissions: [
    { label: "Shipping", type: "allow", schema: "Content__shipping", actions: ["all"] },
    { label: "Masterdata", type: "allow", schema: "Content__masterdata", actions: ["read"] },
    // Optional: only used for presence display; may be revoked at install (graceful degradation).
    { label: "Users", type: "allow", schema: "Content__system__users", actions: ["read"], required: false },
    { label: "Form Collaboration", type: "allow", schema: "formCollaboration", actions: ["read"] },
  ],
}, {
  configurationPath: Path.join(__dirname, '../configuration/config.json'),
  // The bundle this service owns, as plain config ymls. The core derives the ensure
  // operations from them at install.
  configPath: Path.join(__dirname, '../config'),
  // Only what the config files cannot say: what happens to data that already exists. Applied in
  // filename order, and only for versions above the one installed.
  migrationsPath: Path.join(__dirname, '../migrations'),
  // One markdown file per version, named after it. Shown to the operator reviewing this version.
  releasesPath: Path.join(__dirname, '../releases'),
});


let calculateTimeout: NodeJS.Timeout | undefined = undefined;
const calculate = (doc: Partial<IShippingForm>, formCollaboration: FormCollaboration<IShippingForm>) => {

  if (doc.parcelHeight && doc.parcelLength && doc.parcelWidth) {
        console.log(doc.parcelHeight, doc.parcelWidth, doc.parcelLength,);
        formCollaboration.alterDocument({
          parcelCosts: doc.parcelHeight + doc.parcelWidth + doc.parcelLength,
        });
      }
}

const initFormCollaboration = (formCollaboration: FormCollaboration<IShippingForm>) => {
  formCollaboration.onChange((document)=> {
      const doc = formCollaboration.getDocument();

      if (calculateTimeout) {
        clearTimeout(calculateTimeout);
      }
      calculateTimeout = setTimeout(() => calculate(doc, formCollaboration), 500);

    });


    formCollaboration.onPresenceChange((document)=> {
      if (document.length > 0) {
        // console.log("Present Users", document.map(u => u.user.realName));
      }
    });
}

// Collaboration is authenticated, so it can only start once the service is installed.
service.onReady(async () => {
  await service.connector.formCollaboration.joinExisting<IShippingForm>((formCollaboration) => {
    initFormCollaboration(formCollaboration);
  }, "/shipping/parcel");

  service.connector.formCollaboration.joinOnOpen<IShippingForm>((formCollaboration) => {
    initFormCollaboration(formCollaboration);
  }, "/shipping/parcel");
});



const start = async () => {

  try {
    await service.service.start();
    console.log('Fastify started');
  } catch (err) {
    console.error('Fehler beim Starten des Servers:', err);
  }

};
start();
