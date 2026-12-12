import { APP_NAME, SCHEMA_VERSION } from '../core/constants.js';
import { normalizeEvaluation } from '../models/evaluation.js';
import { formatIsoDateDay } from '../utils/formatting.js';
import { validateBackupPayload } from '../utils/validation.js';

/**
 * Construit le payload JSON versionné (Principe 4 : versionner les données).
 */
export function createBackupPayload(evaluations) {
  const now = new Date();
  return {
    schemaVersion: SCHEMA_VERSION,
    app: APP_NAME,
    exportDate: formatIsoDateDay(now),
    exportedAt: now.toISOString(),
    evaluations,
  };
}

export function downloadBackupJson(evaluations) {
  if (!Array.isArray(evaluations) || evaluations.length === 0) {
    return { ok: false, error: 'Aucune évaluation à sauvegarder.' };
  }

  const payload = createBackupPayload(evaluations);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `EvalTP_Sauvegarde_${payload.exportDate}.json`;
  a.click();
  URL.revokeObjectURL(url);
  return { ok: true, count: evaluations.length };
}

export function parseBackupJsonText(jsonText) {
  const parsed = JSON.parse(jsonText);
  const check = validateBackupPayload(parsed);
  if (!check.valid) {
    throw new Error(check.error);
  }

  return {
    schemaVersion: check.schemaVersion,
    evaluations: check.evaluations.map(normalizeEvaluation),
  };
}

export function readBackupJsonFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Aucun fichier sélectionné.'));
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        resolve(parseBackupJsonText(e.target.result));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Impossible de lire ce fichier JSON.'));
      }
    };
    reader.onerror = () => reject(new Error('Impossible de lire ce fichier JSON.'));
    reader.readAsText(file);
  });
}
