import { APP_NAME, SCHEMA_VERSION } from '../core/constants.js';
import { normalizeEvaluation } from '../models/evaluation.js';
import { formatIsoDateDay } from '../utils/formatting.js';
import { validateBackupPayload } from '../utils/validation.js';

function stripSharingAndServerMeta(ev) {
  const norm = normalizeEvaluation(ev);
  return {
    id: norm.id,
    title: norm.title,
    mode: norm.mode,
    updatedAt: norm.updatedAt,
    isActive: false,
    competencies: norm.competencies,
    students: norm.students,
    subgroupNotes: norm.subgroupNotes,
    subgroupMalus: norm.subgroupMalus,
    settings: norm.settings,
  };
}

/**
 * Construit le payload JSON versionné (sans données de partage actives ni métadonnées serveur).
 * En mode portabilité RGPD (Art. 20), peut également inclure le profil enseignant et les soumissions.
 */
export function createBackupPayload(evaluations, { teacher = null, submissions = null } = {}) {
  const now = new Date();
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    app: APP_NAME,
    exportDate: formatIsoDateDay(now),
    exportedAt: now.toISOString(),
    evaluations: (Array.isArray(evaluations) ? evaluations : []).map(stripSharingAndServerMeta),
  };

  if (teacher && typeof teacher === 'object') {
    payload.account = {
      id: teacher.id || '',
      name: teacher.name || '',
      email: teacher.email || '',
    };
  }

  if (Array.isArray(submissions)) {
    payload.submissions = submissions;
  }

  return payload;
}

export function downloadBackupJson(
  evaluations,
  { teacher = null, submissions = null, filenamePrefix = 'EvalTP_Sauvegarde' } = {}
) {
  const list = Array.isArray(evaluations) ? evaluations : [];
  if (list.length === 0 && !teacher && (!Array.isArray(submissions) || submissions.length === 0)) {
    return { ok: false, error: 'Aucune évaluation à sauvegarder.' };
  }

  const payload = createBackupPayload(list, { teacher, submissions });
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}_${payload.exportDate}.json`;
  a.click();
  URL.revokeObjectURL(url);
  return { ok: true, count: list.length };
}

export function parseBackupJsonText(jsonText) {
  const parsed = JSON.parse(jsonText);
  const check = validateBackupPayload(parsed);
  if (!check.valid) {
    throw new Error(check.error);
  }

  return {
    schemaVersion: check.schemaVersion,
    evaluations: check.evaluations.map((raw) =>
      normalizeEvaluation({
        ...raw,
        isActive: false,
        is_shared: false,
        owner: '',
        ownerName: '',
        sharedWith: [],
        sharedGroups: [],
        shareExpiresAt: '',
        pbSynced: false,
      })
    ),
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
