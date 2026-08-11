import HerpApp from "herp-app";
import type { FormCollaboration } from "herp-connect/sdk";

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



// Identity, version, permissions and the folders this app ships are declared in manifest.yml,
// next to this source and read from the working directory at startup.
const app = new HerpApp<IConfiguration>();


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

// Collaboration is authenticated, so it can only start once the app is installed.
app.onReady(async () => {
  await app.connector.formCollaboration.joinExisting<IShippingForm>((formCollaboration) => {
    initFormCollaboration(formCollaboration);
  }, "/shipping/parcel");

  app.connector.formCollaboration.joinOnOpen<IShippingForm>((formCollaboration) => {
    initFormCollaboration(formCollaboration);
  }, "/shipping/parcel");
});



const start = async () => {

  try {
    await app.app.start();
    console.log('Fastify started');
  } catch (err) {
    console.error('Fehler beim Starten des Servers:', err);
  }

};
start();
