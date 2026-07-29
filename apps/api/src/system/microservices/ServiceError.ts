type ErrorStatus = "noConnection" | "badData" | "noPreinstallCheck" | "invalidChecksum" | "alreadyInstalled" | "noTask" | "runtimeUnavailable" | "runtimeError";

export default class ServiceError extends Error {

    public type: string;
    public status: ErrorStatus;
    public statusCode: number;


    constructor(status: ErrorStatus, message: string) {
        super(message);
        this.name = "ServiceError";
        this.status = status;

    }
  }