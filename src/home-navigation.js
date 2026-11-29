document.getElementById('year').textContent = new Date().getFullYear();

const header = document.querySelector('.site-header');

document.addEventListener('click', (event) => {
  for (const menu of header.querySelectorAll('details[open]')) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});

header.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const menu = event.target.closest('details[open]');
  if (!menu) return;
  event.preventDefault();
  menu.open = false;
  menu.querySelector('summary')?.focus();
});

header.addEventListener('click', (event) => {
  const link = event.target.closest('details[open] a[href^="#"]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const destination = document.getElementById(link.hash.slice(1));
  if (!destination) return;
  link.closest('details').open = false;
  // Keep the browser's normal hash navigation and place the keyboard focus
  // at the section rather than leaving it inside the now-hidden menu.
  destination.focus({ preventScroll: true });
});
