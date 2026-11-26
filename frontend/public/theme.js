try {
  const theme = localStorage.getItem("wellora-theme") || "system";
  document.documentElement.dataset.theme =
    theme === "dark" ||
    (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
      ? "dark"
      : "light";
} catch {
  document.documentElement.dataset.theme = "light";
}
