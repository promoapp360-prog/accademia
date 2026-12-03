// Copertine condivise dal catalogo pubblico e dall'area allieve.
export function courseCover(c) {
  if (c.cover_file_id) return `/file/${c.cover_file_id}`;
  if (c.slug === 'corso-base-laminazione-ciglia') return '/static/img/corso-base-laminazione-ciglia.webp';
  if (c.slug === 'laminazione-ciglia-no-colla-coreana') return '/static/img/corso-laminazione-avanzato.webp';
  if (c.slug === 'corso-laminazione-avanzato') return '/static/img/corso-lami-advance.webp';
  if (c.slug === 'percorso-completo') return '/static/img/corso-completo-ciglia-sopracciglia.webp';
  if (c.slug === 'corso-laminazione-sopracciglia-tinta-grafica') return '/static/img/corso-laminazione-sopracciglia.webp';
  return '';
}
