export interface ToolStatus {
    name: string;
    message: string;
    state: "STARTED" | "ENDED" | null;
    timestamp: number;
}

export enum ToolStreamState {
    STARTED = "STARTED",
    ENDED = "ENDED",
    UPDATE = "UPDATE",
    APPEND = "APPEND",
    ROLLBACK = "ROLLBACK"
}
