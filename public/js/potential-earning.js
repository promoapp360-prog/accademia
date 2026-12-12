export function calculatePotentialRevenue({ price, clientsPerDay, workdaysPerWeek, weeksPerMonth }) {
  const cents = Math.round(Number(price) * 100);
  const clients = Number(clientsPerDay);
  const days = Number(workdaysPerWeek);
  const weeks = Number(weeksPerMonth);
  if (![cents, clients, days, weeks].every(Number.isFinite) || cents < 0 ||
      !Number.isInteger(clients) || !Number.isInteger(days) || !Number.isInteger(weeks) ||
      clients < 0 || days < 0 || weeks < 0) {
    throw new RangeError('I valori della simulazione devono essere numeri non negativi.');
  }
  const dailyCents = cents * clients;
  const weeklyCents = dailyCents * days;
  const monthlyCents = weeklyCents * weeks;
  return {
    daily: dailyCents / 100,
    weekly: weeklyCents / 100,
    monthly: monthlyCents / 100,
    yearly: monthlyCents * 12 / 100,
  };
}

const money = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  useGrouping: true,
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatPotentialMoney(value) {
  return money.format(value);
}

function updateText(element, value) {
  if (!element || element.textContent === value) return;
  element.textContent = value;
  element.classList.remove('potential-value-changed');
  requestAnimationFrame(() => element.classList.add('potential-value-changed'));
}

function initializeCalculator(form) {
  const treatment = form.querySelector('[name="treatment"]');
  const price = form.querySelector('[name="price"]');
  const clients = form.querySelector('[name="clients"]');
  const days = form.querySelector('[name="days"]');
  const weeks = form.querySelector('[name="weeks"]');
  const fields = [treatment, price, clients, days, weeks];
  if (fields.some((field) => !field)) return;

  const outputs = {
    daily: document.getElementById('potential-result-daily'),
    weekly: document.getElementById('potential-result-weekly'),
    monthly: document.getElementById('potential-result-monthly'),
    yearly: document.getElementById('potential-result-yearly'),
  };
  const rangeOutputs = {
    clients: document.getElementById('potential-clients-value'),
    days: document.getElementById('potential-days-value'),
    weeks: document.getElementById('potential-weeks-value'),
  };

  const refresh = () => {
    const result = calculatePotentialRevenue({
      price: price.value || 0,
      clientsPerDay: clients.value,
      workdaysPerWeek: days.value,
      weeksPerMonth: weeks.value,
    });
    for (const [key, output] of Object.entries(rangeOutputs)) {
      updateText(output, ({ clients, days, weeks })[key].value);
    }
    for (const [key, output] of Object.entries(outputs)) {
      updateText(output, formatPotentialMoney(result[key]));
    }
  };

  form.addEventListener('submit', (event) => event.preventDefault());
  treatment.addEventListener('change', () => {
    const selected = treatment.selectedOptions[0];
    price.value = selected.dataset.price || '';
    refresh();
  });
  for (const field of [price, clients, days, weeks]) field.addEventListener('input', refresh);
  refresh();
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('[data-potential-calculator]').forEach(initializeCalculator);
}
