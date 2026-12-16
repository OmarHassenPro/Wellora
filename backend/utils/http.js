export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Return the validated value so callers also receive schema defaults and transformations.
export function parse(schema, value) {
  // An unsuccessful parse returns structured issues for the API error handler.
  const result = schema.safeParse(value);
  if (!result.success) {
    // Show callers the first validation issue.
    throw new HttpError(400, result.error.issues[0]?.message || "Check the submitted values.");
  }
  // Return the schema's parsed values so defaults and transformations apply.
  return result.data;
}
