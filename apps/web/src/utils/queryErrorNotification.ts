import { AxiosError } from "axios";
import { INotification } from "../components/notifications/INotifications";

export type ErrorResponse = AxiosError<{message: string}>;


export default function queryErrorNotification(error: ErrorResponse): INotification {
    // Based on status code
    if (error?.response?.status === 403) {
        return {
            message: error.response.data.message, 
            severity: "error", 
            title: "Access forbidden",
        };
    }
    if (error?.response?.status === 400) {
        return {
            message: error.response.data.message, 
            severity: "error", 
            title: "Invalid data",
        };
    }

    // General error with response message
    if (error?.response?.data) {
        return {
            message: error.response.data.message, 
            severity: "error", 
            title: "Could not fetch data",
        };
    } 

    // general errors
    return {
        message: error.message, 
        severity: "error", 
        title: "Could not fetch data",
    };
        
}