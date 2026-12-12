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
