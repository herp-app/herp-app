type ErrorStatus = "noConnection" | "badData" | "noPreinstallCheck" | "invalidChecksum" | "alreadyInstalled";

export default class ServiceError extends Error {

    public type: string;
    public status: ErrorStatus;


    constructor(status: ErrorStatus, message: string) {
        super(message);
        this.name = "ServiceError";
        this.status = status;
    }
  }