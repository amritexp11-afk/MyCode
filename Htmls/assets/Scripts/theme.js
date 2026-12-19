(() => {
  const storageKey = "mycode_theme";
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const validModes = new Set(["system", "light", "dark"]);

  function getMode() {
    const mode = localStorage.getItem(storageKey) || "system";
    return validModes.has(mode) ? mode : "system";
  }

  function apply() {
    const mode = getMode();
    const isDark = mode === "dark" || (mode === "system" && media.matches);
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    document.documentElement.dataset.themeMode = mode;
    document.body?.classList.toggle("theme-dark", isDark);
    document.body?.classList.toggle("theme-light", !isDark);
    document.querySelectorAll("[data-theme-select]").forEach((select) => {
      select.value = mode;
    });
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.content = isDark ? "#17191c" : "#f5f7fb";
  }

  function setMode(mode) {
    if (!validModes.has(mode)) throw new Error("Choose system, light, or dark theme.");
    localStorage.setItem(storageKey, mode);
    apply();
  }

  document.querySelectorAll("[data-theme-select]").forEach((select) => {
    select.addEventListener("change", () => setMode(select.value));
  });
  media.addEventListener("change", () => {
    if (getMode() === "system") apply();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey) apply();
  });
  window.MyCodeTheme = Object.freeze({ getMode, setMode, apply });
  apply();
})();
