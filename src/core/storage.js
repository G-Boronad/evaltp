import { SCHEMA_VERSION, STORAGE_KEY } from './constants.js';
import { normalizeEvaluation } from '../models/evaluation.js';

/**
 * Couche d'accès centralisée à la persistance.
 * Les composants et services métier ne doivent jamais accéder directement à localStorage.
 * Cette abstraction permettra de basculer vers IndexedDB ou une API distante sans
 * modifier le reste de l'application.
 */

export function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        schemaVersion: SCHEMA_VERSION,
        evaluations: [],
        activeEvalId: null,
      };
    }

    const parsed = JSON.parse(raw);
    const evaluations = Array.isArray(parsed.evaluations)
      ? parsed.evaluations.map(normalizeEvaluation)
      : [];

    const activeEvalId =
      parsed.activeEvalId && evaluations.some((e) => e.id === parsed.activeEvalId)
        ? parsed.activeEvalId
        : null;

    return {
      schemaVersion: typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : SCHEMA_VERSION,
      evaluations,
      activeEvalId,
    };
  } catch (err) {
    console.error('Erreur chargement localStorage :', err);
    return {
      schemaVersion: SCHEMA_VERSION,
      evaluations: [],
      activeEvalId: null,
    };
  }
}

export function savePersistedState({ evaluations, activeEvalId }) {
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    evaluations,
    activeEvalId,
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    console.error('Erreur sauvegarde localStorage :', err);
    return {
      ok: false,
      error: 'Impossible de sauvegarder dans le cache du navigateur.',
    };
  }
}

const SENSITIVE_STORAGE_KEYS = [
  'evaltp_merge_undo_v1',
  'evaltp_merged_subs_v1',
  'evaltp_local_submissions_v1',
];

const PREFERENCE_STORAGE_KEYS = ['evaltp_pb_url_pref'];

/**
 * Supprime les caches temporaires contenant potentiellement des données d'étudiants
 * (instantanés pré-fusion, historique de fusions, soumissions locales).
 * Si includeLocalEvaluations vaut true, efface aussi toutes les évaluations du mode local.
 * Si includePreferences vaut true, efface également la préférence d'URL serveur.
 */
export function clearSensitiveBrowserData({
  includeLocalEvaluations = false,
  includePreferences = false,
} = {}) {
  const keys = [
    ...(includeLocalEvaluations ? [STORAGE_KEY] : []),
    ...SENSITIVE_STORAGE_KEYS,
    ...(includePreferences ? PREFERENCE_STORAGE_KEYS : []),
  ];

  for (const key of keys) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore
    }
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }
}

/**
 * Supprime les entrées résiduelles liées à une évaluation spécifique dans les caches
 * locaux et de session (soumissions locales, instantanés pré-fusion, historique de fusion).
 */
export function clearEvaluationLocalCaches(evalId) {
  if (!evalId) return;
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of SENSITIVE_STORAGE_KEYS) {
      try {
        const raw = storage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && evalId in parsed) {
          delete parsed[evalId];
          if (Object.keys(parsed).length === 0) {
            storage.removeItem(key);
          } else {
            storage.setItem(key, JSON.stringify(parsed));
          }
        }
      } catch {
        // Ignore malformed cache entries
      }
    }
  }
}

