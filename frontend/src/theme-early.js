// Sets the theme before the first paint, so a dark page never flashes white (APP-15). A classic script in <head>,
// so it runs before the page is drawn; shared/theme.js takes over once the app has loaded.
(function () {
  try {
    var s = localStorage.getItem('rehearse-theme');
    var dark = s ? s === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    var h = document.documentElement;
    h.classList.add('th-early');
    if (dark) h.classList.add('th-dark');
  } catch (e) { /* no storage: the light theme */ }
})();
