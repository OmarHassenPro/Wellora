export const serviceUnavailableMessage =
  "Wellora’s server is temporarily unavailable. Please try again shortly.";

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function api(
  path,
  { method = "GET", body, signal, download = false } = {},
) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      signal,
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
    throw new ApiError(0, serviceUnavailableMessage);
  }
  if (response.status === 204) return null;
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
  if (!response.ok)
    throw new ApiError(
      response.status,
      data.error || "The request failed.",
      data.details,
    );
  return data;
}

export const post = (path, body) => api(path, { method: "POST", body });
