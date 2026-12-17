import { GRADES, MIN_COMPETENCY_COEF } from '../core/constants.js';

export function isValidGrade(value) {
  return GRADES.includes(value);
}

export function sanitizePositiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function sanitizeCoefficient(value, fallback = 1) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.max(MIN_COMPETENCY_COEF, parsed);
}

export function sanitizePoints(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function sanitizeIsoDate(value) {
  const str = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return '';
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return '';
  }
  return str;
}

/**
 * Valide un fichier de sauvegarde JSON (format versionné schemaVersion >= 1
 * ainsi que les anciens formats v3 ou tableau brut).
 */
export function validateBackupPayload(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'Fichier JSON invalide ou vide.' };
  }

  const evaluations = Array.isArray(parsed) ? parsed : parsed.evaluations;
  if (!Array.isArray(evaluations) || evaluations.length === 0) {
    return { valid: false, error: 'Fichier JSON invalide ou vide.' };
  }

  const schemaVersion =
    typeof parsed.schemaVersion === 'number'
      ? parsed.schemaVersion
      : typeof parsed.version === 'number'
        ? parsed.version
        : 0;

  return {
    valid: true,
    schemaVersion,
    evaluations,
  };
}

export const MIN_PASSWORD_LENGTH = 12;

/**
 * Vérifie la robustesse d'un mot de passe selon les recommandations CNIL :
 * - au moins 12 caractères avec au moins 3 catégories parmi (minuscules, majuscules, chiffres, symboles),
 * - ou une phrase de passe d'au moins 14 caractères.
 */
export function validatePasswordStrength(password) {
  const pwd = String(password || '');
  if (pwd.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`,
    };
  }
  if (pwd.length >= 14) {
    return { valid: true };
  }
  let classes = 0;
  if (/[a-z]/.test(pwd)) classes++;
  if (/[A-Z]/.test(pwd)) classes++;
  if (/[0-9]/.test(pwd)) classes++;
  if (/[^a-zA-Z0-9]/.test(pwd)) classes++;
  if (classes < 3) {
    return {
      valid: false,
      error:
        'Utilisez au moins 3 types de caractères (minuscules, majuscules, chiffres, symboles) ou une phrase de passe de 14 caractères minimum.',
    };
  }
  return { valid: true };
}
