export function formatDateFr(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function formatScoreFr(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return Number(val).toFixed(1).replace(/\.0$/, '').replace('.', ',');
}

export function formatSignedPointsFr(val) {
  const n = Number(val) || 0;
  if (n === 0) return '0';
  const formatted = Math.abs(n).toFixed(1).replace(/\.0$/, '').replace('.', ',');
  return n > 0 ? `+${formatted}` : `−${formatted}`;
}

export function formatIsoDateDay(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateDayFr(isoDay) {
  const str = String(isoDay || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return '';
  const [y, m, d] = str.split('-');
  return `${d}/${m}/${y}`;
}
