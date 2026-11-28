// Dati del footer (corsi pubblicati raggruppati per categoria), in cache per un minuto.
let cache = null; let at = 0;
export async function getFooterData(db) {
  if (cache && Date.now() - at < 60_000) return cache;
  const rows = (await db.query(`SELECT c.slug, c.title, c.is_bundle, cat.name AS category, cat.position AS cpos
    FROM courses c LEFT JOIN categories cat ON cat.id = c.category_id WHERE c.status = 'published'
    ORDER BY cat.position NULLS LAST, cat.id NULLS LAST, c.position, c.id`)).rows;
  const groups = [];
  for (const r of rows) {
    const name = r.category || (r.is_bundle ? 'Percorsi' : 'Corsi');
    let g = groups.find((x) => x.name === name);
    if (!g) { g = { name, items: [] }; groups.push(g); }
    g.items.push({ href: `/corsi/${r.slug}`, label: r.title });
  }
  cache = groups.slice(0, 4); at = Date.now();
  return cache;
}
export function invalidateFooter() { cache = null; }
