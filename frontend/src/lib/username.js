// The first character has stricter rules than the remaining username characters.
export const usernamePattern = /^[a-z0-9][a-z0-9_.-]{2,29}$/i;
export const usernameHint =
  "Start with a letter or number. Use 3–30 letters, numbers, dots, hyphens or underscores.";
