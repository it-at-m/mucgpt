/**
 * ApiError class to handle API errors with status code
 */
export class ApiError extends Error {
    status: number;
    redirectUrl?: string;
    retryAfter?: number;
    reason?: string;
    constructor(message: string, status: number, redirectUrl?: string, retryAfter?: number, reason?: string) {
        super(message);
        this.status = status;
        this.redirectUrl = redirectUrl;
        this.retryAfter = retryAfter;
        this.reason = reason;
        this.name = "ApiError";
    }
}

/**
 * Returns a default GET-Config for fetch
 */
export function getConfig(): RequestInit {
    return {
        headers: getHeaders(),
        mode: "cors",
        credentials: "same-origin",
        redirect: "manual"
    };
}

/**
 * Returns a default POST-Config for fetch
 * @param body Optional body to be transferred
 */

export function postConfig(body?: unknown): RequestInit {
    return {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
        headers: getHeaders(),
        mode: "cors",
        credentials: "same-origin",
        redirect: "manual"
    };
}

/**
 * Returns a POST-Config for file uploads with FormData
 * Note: Content-Type is not set to allow browser to set multipart/form-data boundary
 * @param formData FormData object containing the file(s)
 */
export function postFormDataConfig(formData: FormData): RequestInit {
    const headers = new Headers();
    const csrfToken = getXSRFToken();
    if (csrfToken) {
        headers.append("X-XSRF-TOKEN", csrfToken);
    }
    // Don't set Content-Type - browser will set it with boundary for FormData
    return {
        method: "POST",
        body: formData,
        headers: headers,
        mode: "cors",
        credentials: "same-origin",
        redirect: "manual"
    };
}

/**
 * Returns a default PUT-Config for fetch
 * If available, the version of the entity to be updated is included in this as an "If-Match" header.
 * @param body Optional body to be transferred
 */

export function putConfig(body?: { version?: string | number } & Record<string, unknown>): RequestInit {
    const headers = getHeaders();
    if (body?.version !== undefined) {
        headers.append("If-Match", String(body.version));
    }
    return {
        method: "PUT",
        body: body ? JSON.stringify(body) : undefined,
        headers,
        mode: "cors",
        credentials: "same-origin",
        redirect: "manual"
    };
}

/**
 * Returns a default PATCH-Config for fetch
 * If available, the version of the entity to be updated is included in this as an "If-Match" header.
 * @param body Optional body to be transferred
 */

export function patchConfig(body?: { version?: string | number } & Record<string, unknown>): RequestInit {
    const headers = getHeaders();
    if (body?.version !== undefined) {
        headers.append("If-Match", String(body.version));
    }
    return {
        method: "PATCH",
        body: body ? JSON.stringify(body) : undefined,
        headers,
        mode: "cors",
        credentials: "same-origin",
        redirect: "manual"
    };
}

/**
 * Returns a default DELETE-Config for fetch
 * @param body Optional body to be transferred
 */
export function deleteConfig(body?: unknown): RequestInit {
    return {
        method: "DELETE",
        body: body ? JSON.stringify(body) : undefined,
        headers: getHeaders(),
        mode: "cors",
        credentials: "same-origin",
        redirect: "manual"
    };
}

export function handleRedirect(response: Response, reload = true) {
    if (response.type === "opaqueredirect") {
        if (reload) {
            console.log("reloading shortly");
            setTimeout(() => {
                location.reload();
            }, 5000);
            throw Error("Die Authentifizierungsinformationen sind abgelaufen. Die Seite wird in wenigen Sekunden neu geladen.");
        } else {
            const redirectUrl = response.url;
            if (redirectUrl) {
                window.location.href = redirectUrl; // Manually redirect
            } else {
                throw new Error("Redirect URL not found");
            }
        }
    }
}

export async function handleResponse(response: Response) {
    try {
        const parsedResponse = await response.json();
        if (response.status > 299 || !response.ok) {
            throw Error(parsedResponse.error || parsedResponse.detail || "Unknown error");
        }
        return parsedResponse;
    } catch {
        if (response.status > 299 || !response.ok) {
            throw Error(`Request failed with status ${response.status}`);
        }
        throw Error("Failed to parse response as JSON");
    }
}

/**
 * Builds the headers for the request.
 * @returns {Headers}
 */
export function getHeaders(): Headers {
    const headers = new Headers({
        "Content-Type": "application/json"
    });
    const csrfCookie = getXSRFToken();
    if (csrfCookie !== "") {
        headers.append("X-XSRF-TOKEN", csrfCookie);
    }
    return headers;
}

/**
 * Handles API request execution with consistent error handling
 * @param request The fetch request to execute
 * @param defaultErrorMessage Default error message if none is provided by the API
 * @returns Promise with the parsed response
 */
export async function handleApiRequest<T>(request: () => Promise<Response>, defaultErrorMessage: string): Promise<T> {
    try {
        const response = await request();
        handleRedirect(response, true);

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            let message = errorData.message || `${defaultErrorMessage}: ${response.statusText}`;
            let redirectUrl = errorData.redirect_url;
            let reason: string | undefined;

            if (errorData.detail) {
                if (typeof errorData.detail === "string") {
                    message = errorData.detail;
                } else if (typeof errorData.detail === "object") {
                    message = errorData.detail.message || message;
                    redirectUrl = errorData.detail.redirect_url || redirectUrl;
                    reason = typeof errorData.detail.reason === "string" ? errorData.detail.reason : undefined;
                }
            }

            const retryAfter = Number(response.headers.get("Retry-After"));
            throw new ApiError(message, response.status, redirectUrl, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined, reason);
        }

        const parsedResponse = await handleResponse(response);
        return parsedResponse;
    } catch (error) {
        if (error instanceof ApiError) {
            throw error;
        }
        if (error instanceof Error) {
            throw error;
        }
        throw new Error(`An unexpected error occurred: ${defaultErrorMessage.toLowerCase()}`, { cause: error });
    }
}

/**
 * Returns the XSRF-TOKEN.
 * @returns {string|string}
 */
export function getXSRFToken(): string {
    const help = document.cookie.match("(^|;)\\s*" + "XSRF-TOKEN" + "\\s*=\\s*([^;]+)");
    return (help ? help.pop() : "") as string;
}

// 429 (rate limit) and 503 (service busy, e.g. saturated DB pools) are worth a
// transparent retry for read-only requests; the server tells us how long to wait.
const RETRYABLE_STATUSES = [429, 503];
const GET_RETRY_ATTEMPTS = 2;
const DEFAULT_RETRY_DELAY_MS = 2_000;
// a proxy may send a huge Retry-After, never sleep longer than this per retry
const MAX_RETRY_DELAY_MS = 10_000;
// random extra wait so parallel requests don't retry in lockstep
const RETRY_JITTER_MS = 2_000;

function delay(milliseconds: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}

/**
 * Executes a read-only GET request and transparently retries 429/503 responses
 * (respecting Retry-After, with jitter). Never use this for requests with side
 * effects - those must fail visibly instead of being replayed.
 */
export async function handleApiRequestWithRetry<T>(request: () => Promise<Response>, defaultErrorMessage: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await handleApiRequest<T>(request, defaultErrorMessage);
        } catch (error) {
            if (!(error instanceof ApiError) || !RETRYABLE_STATUSES.includes(error.status) || attempt >= GET_RETRY_ATTEMPTS) {
                throw error;
            }
            const waitMs =
                Math.min(error.retryAfter !== undefined ? error.retryAfter * 1_000 : DEFAULT_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS) +
                Math.random() * RETRY_JITTER_MS;
            await delay(waitMs);
        }
    }
}
