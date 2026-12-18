import { accessibleCourses, courseProgress } from './access.js';
import { priceInfo } from './contacts.js';
import { availableProviders } from './payments.js';
import { courseAvailability, isPreenrollmentCourse } from './course-availability.js';

export async function studentCourses(db, userId) {
  const courses = await accessibleCourses(db, userId);
  return Promise.all(courses.map(async (course) => ({
    ...course, progress: await courseProgress(db, userId, course.id),
  })));
}

export async function upcomingCourses(db, userId) {
  return (await db.query(`
    SELECT c.id, c.slug, c.title, c.subtitle, c.cover_file_id, min(e.starts_at) AS starts_at, max(e.expires_at) AS expires_at
    FROM enrollments e
    JOIN courses c ON c.id = e.course_id
    WHERE e.user_id = $1 AND e.revoked_at IS NULL AND e.starts_at > now()
      AND (e.expires_at IS NULL OR e.expires_at > now())
    GROUP BY c.id ORDER BY min(e.starts_at), c.position, c.id`, [userId])).rows;
}

// Il prezzo è visibile solo nel catalogo autenticato; video e materiali restano protetti.
export async function studentCatalog(db, userId, config, settings) {
  const result = await db.query(`
    SELECT c.id, c.slug, c.title, c.subtitle, c.duration, c.cover_file_id,
      c.is_bundle, c.sale_mode, c.sales_open,
      c.list_price_cents, c.offer_price_cents, c.offer_ends_at, c.price_note,
      EXISTS (
        SELECT 1 FROM enrollments e
        WHERE e.user_id = $1 AND e.revoked_at IS NULL AND e.starts_at <= now()
          AND (e.expires_at IS NULL OR e.expires_at > now())
          AND (e.course_id = c.id OR e.course_id IN
            (SELECT bundle_id FROM bundle_items WHERE course_id = c.id))
      ) AS has_access,
      EXISTS (
        SELECT 1 FROM enrollments e
        WHERE e.user_id = $1 AND e.revoked_at IS NULL AND e.starts_at > now()
          AND (e.expires_at IS NULL OR e.expires_at > now())
          AND (e.course_id = c.id OR e.course_id IN
            (SELECT bundle_id FROM bundle_items WHERE course_id = c.id))
      ) AS has_scheduled
    FROM courses c WHERE c.status = 'published' ORDER BY c.position, c.id`, [userId]);
  const checkoutAvailable = availableProviders(config, settings).some((provider) => ['salone', 'stripe'].includes(provider));
  return result.rows.map((course) => {
    const pricing = priceInfo(course);
    const price = pricing.offer ?? pricing.list;
    const availability = courseAvailability(course);
    const preenrollment = isPreenrollmentCourse(course);
    return {
      ...course,
      salon_price_cents: price,
      availability,
      preenrollment,
      can_buy: !course.has_access && !course.has_scheduled && !preenrollment && course.sales_open && checkoutAvailable && Number(price) > 0,
    };
  });
}

export async function studentOrders(db, userId) {
  return (await db.query(`
    SELECT o.id, o.created_at, o.agreed_price_cents, o.status, c.title, o.method,
      EXISTS(SELECT 1 FROM order_documents od WHERE od.order_id = o.id AND od.user_id = $1)
        OR EXISTS(SELECT 1 FROM digital_access_consents dc WHERE dc.order_id = o.id AND dc.user_id = $1) AS has_document,
      CASE WHEN o.status IN ('pending','partial') THEN o.checkout_token ELSE NULL END AS payment_token
    FROM orders o JOIN courses c ON c.id = o.course_id
    WHERE o.user_id = $1 ORDER BY o.created_at DESC, o.id DESC`, [userId])).rows;
}

export async function studentCertificates(db, userId) {
  return (await db.query(`
    SELECT ce.id, ce.status, ce.issued_at, c.title
    FROM certificates ce JOIN courses c ON c.id = ce.course_id
    WHERE ce.user_id = $1 ORDER BY ce.created_at DESC, ce.id DESC`, [userId])).rows;
}

export async function studentResume(db, userId, courses) {
  if (!courses.length) return null;
  return (await db.query(`
    SELECT l.id AS "lessonId", l.title AS "lessonTitle",
      c.id AS "courseId", c.title AS "courseTitle"
    FROM lesson_progress p
      JOIN lessons l ON l.id = p.lesson_id AND l.published
      JOIN modules m ON m.id = l.module_id JOIN courses c ON c.id = m.course_id
    WHERE p.user_id = $1
      AND m.course_id IN (SELECT value::bigint FROM jsonb_array_elements_text($2::jsonb))
      AND p.last_viewed_at IS NOT NULL
    ORDER BY p.last_viewed_at DESC, l.id DESC LIMIT 1`, [userId, JSON.stringify(courses.map((course) => course.id))])).rows[0] || null;
}
