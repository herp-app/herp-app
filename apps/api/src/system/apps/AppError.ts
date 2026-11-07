/**
 * @file The error an app operation refuses with. Its status decides the REST answer (see
 * replyServiceError): unreachable runtimes 503, an unsigned registration of an installed app 401,
 * everything else 400.
 */

type ErrorStatus = "noConnection" | "badData" | "noPreinstallCheck" | "invalidChecksum" | "alreadyInstalled" | "noTask" | "runtimeUnavailable" | "runtimeError" | "unauthorized";

export default class AppError extends Error {

    public type: string;
    public status: ErrorStatus;
    public statusCode: number;


    constructor(status: ErrorStatus, message: string) {
        super(message);
        this.name = "AppError";
        this.status = status;

    }
  }