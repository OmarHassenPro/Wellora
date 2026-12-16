// Changing this version makes earlier acceptances distinguishable from the current notice.
export const termsVersion = "2026-12-03";
export const hasAcceptedTerms = (user) =>
  user?.termsAcceptedVersion === termsVersion;
