import { certificatePdf } from './pdf.js';
import { dateIt } from '../views/html.js';

// Genera il PDF di un attestato rilasciato. Se userId è indicato, l'attestato deve appartenere a quell'allieva.
export async function buildCertificate(db, settings, certId, userId = null) {
  const c = (await db.query(`SELECT ce.code, ce.issued_at, c.title, u.first_name, u.last_name FROM certificates ce
    JOIN courses c ON c.id = ce.course_id JOIN users u ON u.id = ce.user_id
    WHERE ce.id = $1 AND ce.status = 'issued' AND ($2::bigint IS NULL OR ce.user_id = $2)`, [certId, userId])).rows[0];
  if (!c) return null;
  const sigId = settings.certificate?.signature_file_id;
  const sig = sigId ? (await db.query('SELECT data FROM files WHERE id = $1', [sigId])).rows[0]?.data : null;
  const pdf = certificatePdf({ studentName: `${c.first_name} ${c.last_name}`.trim(), courseTitle: c.title, dateText: dateIt(c.issued_at), code: c.code,
    academyName: settings.academy.name, teacherName: settings.academy.teacher_name || '', signatureJpeg: sig || null, texts: settings.certificate || {} });
  return { pdf, code: c.code };
}
