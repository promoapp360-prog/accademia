import { html } from './html.js';

export function potentialEarningSection() {
  return html`
    <section class="potential" id="potenziale-di-guadagno" aria-labelledby="potential-title">
      <div class="wrap potential-wrap">
        <header class="potential-heading">
          <p class="potential-eyebrow">Il tuo potenziale di guadagno</p>
          <h2 id="potential-title">Trasforma la tua passione in una professione redditizia.</h2>
          <p class="potential-intro">Investire nella tua formazione significa investire nel tuo futuro. Scopri quanto potresti fatturare offrendo trattamenti professionali di laminazione anche con sole 3 clienti al giorno.</p>
        </header>

        <div class="potential-treatments" aria-label="Esempi di fatturato potenziale">
          <article class="potential-treatment">
            <div class="potential-treatment-top">
              <h3>Laminazione ciglia</h3>
              <p class="potential-price">40–45 € <span>per trattamento</span></p>
            </div>
            <dl class="potential-breakdown">
              <div><dt>3 clienti al giorno</dt><dd>120–135 €</dd></div>
              <div><dt>Fatturato settimanale</dt><dd>600–675 €</dd></div>
            </dl>
            <div class="potential-monthly">
              <span>Fatturato mensile potenziale</span>
              <strong>2.400–2.700 €</strong>
            </div>
          </article>

          <article class="potential-treatment">
            <div class="potential-treatment-top">
              <h3>Laminazione sopracciglia</h3>
              <p class="potential-price">20 € <span>per trattamento</span></p>
            </div>
            <dl class="potential-breakdown">
              <div><dt>3 clienti al giorno</dt><dd>60 €</dd></div>
              <div><dt>Fatturato settimanale</dt><dd>300 €</dd></div>
            </dl>
            <div class="potential-monthly">
              <span>Fatturato mensile potenziale</span>
              <strong>1.200 €</strong>
            </div>
          </article>

          <article class="potential-treatment potential-treatment-combo">
            <div class="potential-treatment-top">
              <p class="potential-combo-label">Il maggiore potenziale di fatturato</p>
              <h3>Combo ciglia + sopracciglia</h3>
              <p class="potential-price">60 € <span>per trattamento</span></p>
            </div>
            <dl class="potential-breakdown">
              <div><dt>3 clienti al giorno</dt><dd>180 €</dd></div>
              <div><dt>Fatturato settimanale</dt><dd>900 €</dd></div>
            </dl>
            <div class="potential-monthly">
              <span>Fatturato mensile potenziale</span>
              <strong>3.600 €</strong>
            </div>
          </article>
        </div>

        <section class="potential-calculator" aria-labelledby="potential-calculator-title">
          <div class="potential-calculator-heading">
            <h3 id="potential-calculator-title">Calcola il tuo potenziale di guadagno</h3>
            <p>Immagina il tuo futuro professionale. Personalizza i valori e scopri quanto potresti fatturare con la laminazione.</p>
          </div>
          <div class="potential-calculator-grid">
            <form class="potential-controls" data-potential-calculator>
              <div class="potential-field">
                <label for="potential-treatment-select">Tipologia di trattamento</label>
                <select id="potential-treatment-select" name="treatment">
                  <option value="lashes" data-price="45">Laminazione ciglia</option>
                  <option value="brows" data-price="20">Laminazione sopracciglia</option>
                  <option value="combo" data-price="60">Combo ciglia + sopracciglia</option>
                </select>
              </div>
              <div class="potential-field">
                <label for="potential-price">Prezzo per trattamento</label>
                <div class="potential-price-input"><input id="potential-price" name="price" type="number" min="1" max="500" step="0.5" value="45" inputmode="decimal"><span>€</span></div>
              </div>
              <div class="potential-range">
                <div class="potential-range-label"><label for="potential-clients">Clienti al giorno</label><output id="potential-clients-value" for="potential-clients">3</output></div>
                <input id="potential-clients" name="clients" type="range" min="1" max="10" step="1" value="3">
              </div>
              <div class="potential-range">
                <div class="potential-range-label"><label for="potential-days">Giorni lavorativi a settimana</label><output id="potential-days-value" for="potential-days">5</output></div>
                <input id="potential-days" name="days" type="range" min="1" max="7" step="1" value="5">
              </div>
              <div class="potential-range">
                <div class="potential-range-label"><label for="potential-weeks">Settimane lavorative al mese</label><output id="potential-weeks-value" for="potential-weeks">4</output></div>
                <input id="potential-weeks" name="weeks" type="range" min="1" max="5" step="1" value="4">
              </div>
            </form>

            <div class="potential-results">
              <p class="potential-results-label">La tua simulazione</p>
              <div class="potential-result-monthly">
                <span>Fatturato mensile potenziale</span>
                <strong id="potential-result-monthly" aria-live="polite">2.700 €</strong>
              </div>
              <dl class="potential-result-support">
                <div><dt>Al giorno</dt><dd id="potential-result-daily">135 €</dd></div>
                <div><dt>A settimana</dt><dd id="potential-result-weekly">675 €</dd></div>
                <div><dt>In un anno</dt><dd id="potential-result-yearly">32.400 €</dd></div>
              </dl>
            </div>
          </div>
        </section>

        <div class="potential-motivation">
          <h3>La tua competenza può diventare la tua indipendenza.</h3>
          <p>Questi numeri rappresentano il potenziale di un singolo trattamento, senza considerare tutti gli altri servizi che potresti offrire alle tue clienti.</p>
          <p>Non sottovalutare la laminazione: imparare a eseguirla correttamente, valorizzarla e proporla alle tue clienti può trasformarla in un’importante fonte di fatturato per la tua attività.</p>
          <p>Con Mary Beauty Expert Academy acquisisci competenze professionali e tecniche specializzate per costruire il tuo percorso nel mondo della bellezza.</p>
          <p class="potential-final-line">Non limitarti a immaginare il tuo futuro. Inizia a costruirlo.</p>
        </div>

        <div class="potential-cta">
          <div class="potential-cta-copy">
            <h3>Fai il prossimo passo nella tua formazione.</h3>
            <p>Scopri il percorso formativo più adatto alle tue esigenze e inizia a investire concretamente nel tuo futuro professionale.</p>
          </div>
          <div class="potential-cta-actions">
            <a class="btn" href="/call">Prenota una call gratuita</a>
            <a class="btn btn-outline" href="/corsi">Scopri i nostri corsi</a>
          </div>
        </div>

        <p class="potential-disclaimer">Le cifre riportate rappresentano simulazioni indicative di fatturato lordo, prima della deduzione di costi, materiali, imposte e contributi. I risultati effettivi dipendono dalle competenze acquisite, dalla clientela, dalla domanda di mercato e dall’organizzazione dell’attività. Non costituiscono una promessa o una garanzia di guadagno.</p>
      </div>
    </section>
  `;
}
