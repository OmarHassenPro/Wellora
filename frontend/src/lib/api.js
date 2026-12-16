export const serviceUnavailableMessage =
  "Wellora’s server is temporarily unavailable. Please try again shortly.";

// Preserve structured API errors so pages can react to a code as well as show a message.
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Centralize the API prefix and response handling for all browser requests.
export async function api(
  path,
  { method = "GET", body, signal, download = false } = {},
) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal,
      // Include the session cookie on requests to the Wellora origin.
      credentials: "same-origin",
      // Let the browser set the multipart boundary for uploads.
      headers:
        body && !(body instanceof FormData)
          ? { "Content-Type": "application/json" }
          : undefined,
      body:
        body instanceof FormData
          ? body
          : body === undefined
            ? undefined
            : JSON.stringify(body),
    });
  } catch (error) {
    // Cancelled requests should stay distinct from connection failures.
    if (error.name === "AbortError") throw error;
    // Status zero distinguishes an unreachable service from an HTTP error response.
    throw new ApiError(0, serviceUnavailableMessage);
  }
  // Skip JSON parsing when the API returns no content.
  if (response.status === 204) return null;
  // Read file downloads as bytes for the caller.
  if (response.ok && download) return response.blob();
  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(
      response.status,
      response.status >= 500
        ? serviceUnavailableMessage
        : "Wellora received an unexpected response. Please try again.",
    );
  }
  // A successfully decoded response can still contain a server error.
  if (!response.ok)
    throw new ApiError(
      response.status,
      data.error || "The request failed.",
      data.details,
    );
  return data;
}

// Keep POST requests on the same error path as reads.
export const post = (path, body) => api(path, { method: "POST", body });
