// Piccole comodità del gestionale (nessun dato riservato qui dentro)
document.addEventListener('submit', (e) => {
  const msg = e.target.getAttribute('data-confirm');
  if (msg && !window.confirm(msg)) e.preventDefault();
});
document.addEventListener('focusin', (e) => {
  if (e.target.classList && e.target.classList.contains('copy')) e.target.select();
});
document.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('[data-copy]');
  if (!btn) return;
  const field = document.getElementById(btn.getAttribute('data-copy'));
  if (!field) return;
  field.select();
  const done = () => { const t = btn.textContent; btn.textContent = 'Copiato'; btn.classList.add('is-copied'); setTimeout(() => { btn.textContent = t; btn.classList.remove('is-copied'); }, 1500); };
  if (navigator.clipboard) navigator.clipboard.writeText(field.value).then(done, () => { document.execCommand('copy'); done(); });
  else { document.execCommand('copy'); done(); }
});
// Condivisione nativa da telefono (menu "Condividi" del sistema), solo dove disponibile
document.querySelectorAll('[data-share-url]').forEach((btn) => {
  if (!navigator.share) return;
  btn.hidden = false;
  btn.addEventListener('click', () => {
    navigator.share({ title: btn.getAttribute('data-share-title') || '', url: btn.getAttribute('data-share-url') }).catch(() => {});
  });
});
