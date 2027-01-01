// Light / dark theme: follows the system until the visitor picks one.
(() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  let saved = null;
  try { saved = localStorage.getItem('theme'); } catch {}
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'theme-toggle';

  function apply(theme) {
    root.dataset.theme = theme;
    button.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
    dispatchEvent(new Event('themechange'));
  }
  apply(saved || (system.matches ? 'dark' : 'light'));

  button.addEventListener('click', () => {
    saved = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', saved); } catch {}
    apply(saved);
  });
  system.addEventListener('change', e => { if (!saved) apply(e.matches ? 'dark' : 'light'); });
  document.addEventListener('DOMContentLoaded', () => document.querySelector('nav').append(button));
})();
