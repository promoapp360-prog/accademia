import { html, dateIt } from './html.js';
import { csrfField } from './layout.js';
import { DIGITAL_CONSENTS } from '../services/legal-documents.js';

export function digitalConsent(ctx, courseId, state, next) {
  return html`<section class="edit-box" aria-labelledby="digital-consent-title">
    <h2 id="digital-consent-title">Prima di iniziare i contenuti</h2>
    <p>Il pagamento è confermato. Per accedere ai video o ai materiali prima della fine del termine ordinario di recesso (${dateIt(state.withdrawal_until, true)}), richiedi espressamente l’avvio anticipato.</p>
    <p>La sola apertura dell’indice non avvia la fornitura. Puoi anche attendere il termine indicato, oppure <a href="/recesso">comunicare il recesso</a>, se previsto. <a href="/termini" target="_blank" rel="noopener">Leggi le condizioni complete</a>.</p>
    <h3>1. Accetta e conserva la conferma</h3>
    <form class="form" method="post" action="/area/corsi/${courseId}/consenso">
      ${csrfField(ctx)}
      ${DIGITAL_CONSENTS.map((text, i) => html`<div class="check"><input id="digital-${i}" name="consent_${i}" type="checkbox" value="1" required><label for="digital-${i}">${text}</label></div>`)}
      <button class="btn btn-outline">Accetta e scarica la conferma</button>
    </form>
    <h3>2. Richiedi l’avvio</h3>
    <p>Dopo aver conservato la conferma, puoi iniziare. Il caricamento dei video esterni richiede una scelta separata, non il consenso al marketing.</p>
    <form method="post" action="/area/corsi/${courseId}/avvia">${csrfField(ctx)}
      <input type="hidden" name="next" value="${next}"><button class="btn">Avvia i contenuti</button></form>
  </section>`;
}
