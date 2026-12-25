// Runs before the first paint, so the saved theme never flashes the wrong colors.
// This is a separate file (not inline in index.html) so the Content-Security-Policy can
// say script-src 'self' without allowing inline scripts.
try {
  var saved = localStorage.getItem("uptimeglass-theme");
  if (saved === "light" || saved === "dark") {
    document.documentElement.setAttribute("data-theme", saved);
  }
} catch (error) {
  /* storage can be blocked: the default dark theme is fine */
}
