import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseAvailability, isPreenrollmentCourse, courseAccessStartDate, COMMON_COURSE_GUARANTEES } from '../src/services/course-availability.js';

const BEFORE_DEC28 = new Date('2026-12-18T12:00:00+01:00');
const AFTER_DEC28 = new Date('2026-12-28T10:00:00+01:00');

test('Base e Coreana sono acquistabili da subito; Coreana avvisa che è inclusa in Lami Advance e Percorso completo', () => {
  const base = courseAvailability({ slug: 'corso-base-laminazione-ciglia', sales_open: true }, BEFORE_DEC28);
  assert.equal(base.mode, 'immediate');
  assert.equal(base.accessMonths, 3);
  assert.equal(courseAccessStartDate({ slug: 'corso-base-laminazione-ciglia', sales_open: true }, BEFORE_DEC28), null);

  const coreana = courseAvailability({ slug: 'laminazione-ciglia-no-colla-coreana', sales_open: true }, BEFORE_DEC28);
  assert.equal(coreana.mode, 'immediate');
  assert.equal(coreana.certificatesCount, 2);
  assert.match(coreana.koreanNote, /Lami Advance/);
  assert.match(coreana.koreanNote, /Percorso completo/);
});

test('Lami Advance è acquistabile da subito ma le lezioni partono dal 28 dicembre 2026', () => {
  const before = courseAvailability({ slug: 'corso-laminazione-avanzato', sales_open: true }, BEFORE_DEC28);
  assert.equal(before.mode, 'scheduled');
  assert.equal(before.accessMonths, 6);
  assert.equal(before.certificatesCount, 4);
  assert.match(before.koreanNote, /già inclusa la tecnica coreana/);
  const startIso = courseAccessStartDate({ slug: 'corso-laminazione-avanzato', sales_open: true }, BEFORE_DEC28);
  assert.ok(startIso && new Date(startIso).getTime() === new Date('2026-12-28T00:00:00+01:00').getTime());

  const after = courseAvailability({ slug: 'corso-laminazione-avanzato', sales_open: true }, AFTER_DEC28);
  assert.equal(after.mode, 'immediate');
  assert.equal(courseAccessStartDate({ slug: 'corso-laminazione-avanzato', sales_open: true }, AFTER_DEC28), null);
});

test('Sopracciglia e Lami Express sono in preiscrizione finché sales_open è false e diventano acquistabili quando riaperti', () => {
  for (const slug of ['corso-laminazione-sopracciglia-tinta-grafica', 'percorso-completo']) {
    assert.equal(isPreenrollmentCourse({ slug, sales_open: false }, BEFORE_DEC28), true);
    assert.equal(isPreenrollmentCourse({ slug, sales_open: true }, BEFORE_DEC28), false);
  }
  const full = courseAvailability({ slug: 'percorso-completo', sales_open: false }, BEFORE_DEC28);
  assert.equal(full.certificatesCount, 7);
  assert.equal(full.accessMonths, 6);
  assert.match(full.koreanNote, /già inclusa la tecnica coreana/);
  assert.match(COMMON_COURSE_GUARANTEES.materials, /PDF/);
  assert.match(COMMON_COURSE_GUARANTEES.updates, /WhatsApp/);
});
