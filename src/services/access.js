// Accesso ai corsi: iscrizioni dirette o tramite pacchetto (percorso completo).
const ACTIVE = `e.revoked_at IS NULL AND e.starts_at <= now() AND (e.expires_at IS NULL OR e.expires_at > now())`;

// Corsi a cui l'allieva ha accesso (diretto o incluso in un pacchetto), con scadenza più favorevole.
export async function accessibleCourses(db, userId) {
  const r = await db.query(`
    WITH grants AS (
      SELECT e.course_id AS course_id, e.expires_at, NULL::text AS via FROM enrollments e WHERE e.user_id = $1 AND ${ACTIVE}
      UNION ALL
      SELECT bi.course_id, e.expires_at, b.title FROM enrollments e
        JOIN courses b ON b.id = e.course_id AND b.is_bundle
        JOIN bundle_items bi ON bi.bundle_id = b.id
      WHERE e.user_id = $1 AND ${ACTIVE}
    )
    SELECT c.id, c.slug, c.title, c.subtitle, c.cover_file_id, c.certificate_mode,
      CASE WHEN bool_or(g.expires_at IS NULL) THEN NULL ELSE max(g.expires_at) END AS expires_at,
      string_agg(DISTINCT g.via, ', ') AS via
    FROM grants g JOIN courses c ON c.id = g.course_id
    WHERE NOT c.is_bundle
    GROUP BY c.id ORDER BY c.position, c.id`, [userId]);
  return r.rows;
}

export async function hasCourseAccess(db, userId, courseId) {
  const r = await db.query(`SELECT 1 FROM enrollments e WHERE e.user_id = $1 AND ${ACTIVE}
    AND (e.course_id = $2 OR e.course_id IN (SELECT bundle_id FROM bundle_items WHERE course_id = $2)) LIMIT 1`, [userId, courseId]);
  return r.rows.length > 0;
}

export async function courseProgress(db, userId, courseId) {
  const r = await db.query(`SELECT count(l.id)::int AS total, count(p.completed_at)::int AS done,
      (SELECT l2.id FROM lesson_progress p2 JOIN lessons l2 ON l2.id = p2.lesson_id JOIN modules m2 ON m2.id = l2.module_id
        WHERE p2.user_id = $1 AND m2.course_id = $2 AND l2.published ORDER BY p2.last_viewed_at DESC LIMIT 1) AS last_lesson_id
    FROM lessons l JOIN modules m ON m.id = l.module_id
    LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = $1
    WHERE m.course_id = $2 AND l.published`, [userId, courseId]);
  const { total, done, last_lesson_id: lastLessonId } = r.rows[0];
  const percent = total ? Math.round((done / total) * 100) : 0;
  const state = total > 0 && done === total ? 'completato' : (done > 0 || lastLessonId ? 'in corso' : 'da iniziare');
  return { total, done, percent, state, lastLessonId };
}

export async function courseOutline(db, courseId, userId = null) {
  const mods = (await db.query('SELECT id, title FROM modules WHERE course_id = $1 ORDER BY position, id', [courseId])).rows;
  const lessons = (await db.query(`SELECT l.id, l.module_id, l.title, p.completed_at FROM lessons l JOIN modules m ON m.id = l.module_id
    LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = $2
    WHERE m.course_id = $1 AND l.published ORDER BY m.position, m.id, l.position, l.id`, [courseId, userId])).rows;
  return mods.map((m) => ({ ...m, lessons: lessons.filter((l) => l.module_id === m.id) }));
}

// Dopo il completamento di una lezione: se il corso è completato e il rilascio è automatico emette l'attestato.
// In modalità manuale l'allieva invia la richiesta esplicita tramite il pulsante a fine corso.
export async function afterLessonCompleted(db, userId, courseId) {
  const p = await courseProgress(db, userId, courseId);
  if (p.state !== 'completato') return p;
  const c = (await db.query('SELECT certificate_mode FROM courses WHERE id = $1', [courseId])).rows[0];
  if (!c || c.certificate_mode !== 'auto') return p;
  const { randomToken } = await import('../http/core.js');
  const code = 'MBE-' + randomToken(6).replace(/[^A-Za-z0-9]/g, 'X').toUpperCase().slice(0, 8);
  const r = await db.query(`INSERT INTO certificates(code, user_id, course_id, status, issued_at) VALUES ($1,$2,$3,'issued',now())
    ON CONFLICT (user_id, course_id) DO NOTHING`, [code, userId, courseId]);
  p.certificateIssued = r.rowCount > 0;
  return p;
}

export async function requestCourseCertificate(db, userId, courseId) {
  const existing = (await db.query('SELECT id, status FROM certificates WHERE user_id = $1 AND course_id = $2', [userId, courseId])).rows[0];
  if (existing) return { created: false, status: existing.status, id: existing.id };
  const c = (await db.query('SELECT title, certificate_mode FROM courses WHERE id = $1', [courseId])).rows[0];
  if (!c || c.certificate_mode === 'disabled') return { created: false, status: 'disabled', title: c?.title || '' };
  const { randomToken } = await import('../http/core.js');
  const code = 'MBE-' + randomToken(6).replace(/[^A-Za-z0-9]/g, 'X').toUpperCase().slice(0, 8);
  const status = c.certificate_mode === 'auto' ? 'issued' : 'pending';
  const r = await db.query(
    status === 'issued'
      ? `INSERT INTO certificates(code, user_id, course_id, status, issued_at) VALUES ($1,$2,$3,'issued',now())
         ON CONFLICT (user_id, course_id) DO NOTHING RETURNING id, status`
      : `INSERT INTO certificates(code, user_id, course_id, status) VALUES ($1,$2,$3,'pending')
         ON CONFLICT (user_id, course_id) DO NOTHING RETURNING id, status`,
    [code, userId, courseId],
  );
  if (r.rowCount > 0) return { created: true, status: r.rows[0].status, id: r.rows[0].id, title: c.title };
  const again = (await db.query('SELECT id, status FROM certificates WHERE user_id = $1 AND course_id = $2', [userId, courseId])).rows[0];
  return { created: false, status: again?.status || status, id: again?.id, title: c.title };
}

export async function grantAccess(c, { userId, courseId, source = 'manual', orderId = null, accessDays = null, startsAt = null, note = '' }) {
  return (await c.query(`INSERT INTO enrollments(user_id, course_id, source, order_id, starts_at, expires_at, note)
    VALUES ($1,$2,$3,$4, GREATEST(now(), COALESCE($6::timestamptz, now())),
      CASE WHEN $5::int > 0 THEN GREATEST(now(), COALESCE($6::timestamptz, now())) + make_interval(days => $5::int) END, $7) RETURNING id`,
  [userId, courseId, source, orderId, accessDays || 0, startsAt || null, note])).rows[0].id;
}
