// Piccole comodità del gestionale (nessun dato riservato qui dentro)
document.addEventListener('submit', (e) => {
  const msg = e.target.getAttribute('data-confirm');
  if (msg && !window.confirm(msg)) e.preventDefault();
});
document.addEventListener('focusin', (e) => {
  if (e.target.classList && e.target.classList.contains('copy')) e.target.select();
});
