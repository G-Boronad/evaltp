import PocketBase, { BaseAuthStore } from 'pocketbase';
import { EVALUATION_MODES, FIXED_SCALE } from '../core/constants.js';
import { normalizeEvaluation } from '../models/evaluation.js';
import { markStudentAbsent, markStudentPresent } from '../models/student.js';
import { computeEvaluationStats } from './statistics.js';
import { isValidGrade, sanitizeIsoDate, sanitizePoints } from '../utils/validation.js';

const PB_URL_PREF_KEY = 'evaltp_pb_url_pref';
const LOCAL_SUBMISSIONS_KEY = 'evaltp_local_submissions_v1';
const SAFE_RECORD_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

/**
 * Valide une URL de serveur PocketBase (http/https uniquement).
 */
export function validatePocketBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error("Veuillez saisir une URL de serveur PocketBase valide (ex. http://127.0.0.1:8090).");
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Format d'URL invalide. Utilisez http:// ou https://.");
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Seuls les protocoles http:// et https:// sont autorisés.');
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

export function isValidRecordId(id) {
  return typeof id === 'string' && SAFE_RECORD_ID_RE.test(id);
}

export function getDefaultPocketBaseUrl() {
  try {
    const saved = localStorage.getItem(PB_URL_PREF_KEY);
    if (saved) {
      return validatePocketBaseUrl(saved);
    }
  } catch {
    // Ignore invalid stored preference
  }

  const envUrl = import.meta.env?.VITE_POCKETBASE_URL;
  if (envUrl) {
    try {
      return validatePocketBaseUrl(envUrl);
    } catch {
      // Ignore invalid env url
    }
  }

  return window.location.origin;
}

export function savePocketBaseUrlPreference(rawUrl) {
  const cleanUrl = validatePocketBaseUrl(rawUrl);
  try {
    localStorage.setItem(PB_URL_PREF_KEY, cleanUrl);
  } catch {
    // Ignore storage quota errors
  }
  recreatePbClient(cleanUrl);
  return cleanUrl;
}

export function resetPocketBaseUrlPreference() {
  try {
    localStorage.removeItem(PB_URL_PREF_KEY);
  } catch {
    // Ignore
  }
  const fallback = getDefaultPocketBaseUrl();
  recreatePbClient(fallback);
  return fallback;
}

/**
 * Client PocketBase avec BaseAuthStore en mémoire uniquement :
 * le jeton Bearer n'est jamais écrit dans localStorage ni sessionStorage.
 */
let pbClient = new PocketBase(getDefaultPocketBaseUrl(), new BaseAuthStore());
pbClient.autoCancellation(false);

function recreatePbClient(url) {
  const prevToken = pbClient.authStore.token;
  const prevRecord = pbClient.authStore.record;
  const store = new BaseAuthStore();
  if (prevToken && prevRecord) {
    store.save(prevToken, prevRecord);
  }
  pbClient = new PocketBase(url, store);
  pbClient.autoCancellation(false);
}

export function getPbClient() {
  return pbClient;
}

export function getPocketBaseUrl() {
  return pbClient.baseURL;
}

/**
 * Vérifie si le serveur PocketBase répond sur /api/health.
 */
export async function checkPocketBaseHealth(customUrl) {
  const baseUrl = customUrl ? validatePocketBaseUrl(customUrl) : pbClient.baseURL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, status: res.status };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, status: res.status };
    }
    const data = await res.json();
    return { ok: Number(data?.code) === 200 || res.ok, message: data?.message || 'API is healthy.' };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

export function formatPocketBaseError(err, fallback = 'Erreur de communication avec PocketBase.') {
  if (!err) return fallback;
  if (err.status === 0 || err.isAbort) {
    return `Serveur PocketBase inaccessible (${pbClient.baseURL}). Vérifiez que Docker / PocketBase est bien démarré.`;
  }
  if (err.status === 400) {
    const fieldErrors = err?.response?.data;
    if (fieldErrors && typeof fieldErrors === 'object') {
      const firstKey = Object.keys(fieldErrors)[0];
      const detail = fieldErrors[firstKey]?.message;
      if (detail) {
        return `${firstKey} : ${detail}`;
      }
    }
    return err?.response?.message || 'Identifiants invalides ou données incorrectes.';
  }
  if (err.status === 401 || err.status === 403) {
    return 'Accès refusé. Veuillez vous reconnecter ou vérifier les règles API PocketBase.';
  }
  if (err.status === 404) {
    const rawMsg = String(err?.response?.message || err?.message || '').trim();
    const reqUrl = String(err?.url || '');
    const isSubmissionsReq = reqUrl.includes('/collections/submissions');

    if (rawMsg.toLowerCase().includes('missing collection context')) {
      if (isSubmissionsReq) {
        return 'La collection PocketBase « submissions » est introuvable. Créez-la dans PocketBase (champs : evaluation, candidate_name, answers, score) ou importez pocketbase/pb_schema.json.';
      }
      return 'Collection PocketBase introuvable. Vérifiez les collections créées dans votre interface PocketBase.';
    }

    if (isSubmissionsReq) {
      return "Impossible d'enregistrer dans « submissions » (erreur 404). Vérifiez que la collection « submissions » existe dans PocketBase et que sa règle Create autorise le partage (evaluation.is_shared = true).";
    }

    return 'Ressource introuvable ou accès désactivé.';
  }
  return err?.message || fallback;
}

/* ==================== AUTHENTIFICATION (users) ==================== */

export function getCurrentTeacher() {
  if (!pbClient.authStore.isValid || !pbClient.authStore.record) {
    return null;
  }
  const rec = pbClient.authStore.record;
  return {
    id: rec.id,
    email: rec.email || '',
    name: rec.name || rec.email || 'Enseignant',
  };
}

export function isTeacherAuthenticated() {
  return Boolean(pbClient.authStore.isValid && pbClient.authStore.record?.id);
}

export async function loginTeacher(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Veuillez renseigner votre email et votre mot de passe.');
  }
  try {
    await pbClient.collection('users').authWithPassword(cleanEmail, password);
    return getCurrentTeacher();
  } catch (err) {
    throw new Error(formatPocketBaseError(err, 'Email ou mot de passe incorrect.'));
  }
}

export async function registerTeacher({ name, email, password, passwordConfirm }) {
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();

  if (!cleanName) {
    throw new Error('Veuillez indiquer votre nom.');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Veuillez indiquer une adresse email valide.');
  }
  if (!password || password.length < 8) {
    throw new Error('Le mot de passe doit contenir au moins 8 caractères.');
  }
  if (password !== passwordConfirm) {
    throw new Error('Les deux mots de passe ne correspondent pas.');
  }

  try {
    await pbClient.collection('users').create({
      name: cleanName,
      email: cleanEmail,
      password,
      passwordConfirm,
      emailVisibility: false,
    });
    await pbClient.collection('users').authWithPassword(cleanEmail, password);
    return getCurrentTeacher();
  } catch (err) {
    throw new Error(formatPocketBaseError(err, 'Impossible de créer le compte enseignant.'));
  }
}

export function logoutTeacher() {
  pbClient.authStore.clear();
}

/* ==================== CONVERSION ÉVALUATIONS ==================== */

export function evaluationToPbPayload(ev, ownerId) {
  return {
    owner: ownerId,
    title: String(ev.title || 'Évaluation TP').trim(),
    mode: ev.mode === EVALUATION_MODES.SUBGROUP ? EVALUATION_MODES.SUBGROUP : EVALUATION_MODES.INDIVIDUAL,
    is_shared: Boolean(ev.isActive),
    competencies: Array.isArray(ev.competencies) ? ev.competencies : [],
    students: Array.isArray(ev.students) ? ev.students : [],
    subgroupNotes: ev.subgroupNotes && typeof ev.subgroupNotes === 'object' ? ev.subgroupNotes : {},
    subgroupMalus: ev.subgroupMalus && typeof ev.subgroupMalus === 'object' ? ev.subgroupMalus : {},
    settings: {
      maxScore: ev.settings?.maxScore ?? 20,
      scale: { ...FIXED_SCALE },
    },
  };
}

export function pbRecordToEvaluation(record) {
  const settings = record?.settings && typeof record.settings === 'object' ? record.settings : {};

  return normalizeEvaluation({
    id: record.id,
    title: record.title || 'Évaluation TP',
    owner: record.owner || '',
    isActive: Boolean(record.is_shared),
    pbSynced: true,
    updatedAt: record.updated || record.created || new Date().toISOString(),
    mode: record.mode || settings.mode || EVALUATION_MODES.INDIVIDUAL,
    settings: {
      maxScore: settings.maxScore,
      scale: settings.scale,
    },
    competencies: Array.isArray(record.competencies) ? record.competencies : [],
    students: Array.isArray(record.students) ? record.students : [],
    subgroupNotes:
      record.subgroupNotes && typeof record.subgroupNotes === 'object' ? record.subgroupNotes : {},
    subgroupMalus:
      record.subgroupMalus && typeof record.subgroupMalus === 'object' ? record.subgroupMalus : {},
  });
}

/* ==================== CRUD EVALUATIONS ==================== */

export async function fetchOwnerEvaluations() {
  const teacher = getCurrentTeacher();
  if (!teacher) return [];
  try {
    const records = await pbClient.collection('evaluations').getFullList({
      filter: pbClient.filter('owner = {:ownerId}', { ownerId: teacher.id }),
      sort: '-updated',
    });
    if (!Array.isArray(records)) {
      throw new Error('Réponse PocketBase invalide.');
    }
    return records.filter((r) => r && r.id).map(pbRecordToEvaluation);
  } catch (err) {
    throw new Error(formatPocketBaseError(err, 'Impossible de charger vos évaluations.'));
  }
}

export async function fetchSharedEvaluation(evalId) {
  if (!isValidRecordId(evalId)) {
    throw new Error("Identifiant d'évaluation invalide.");
  }
  try {
    const record = await pbClient.collection('evaluations').getOne(evalId);
    if (!record || !record.id) {
      throw new Error(`Serveur PocketBase introuvable à l'adresse ${pbClient.baseURL}.`);
    }
    const ev = pbRecordToEvaluation(record);
    if (!ev.isActive && (!pbClient.authStore.isValid || pbClient.authStore.record?.id !== ev.owner)) {
      throw new Error("Cette évaluation n'est plus ouverte au partage.");
    }
    return ev;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('ouverte au partage') || err.message.includes('Serveur PocketBase introuvable'))
    ) {
      throw err;
    }
    throw new Error(
      formatPocketBaseError(
        err,
        "Impossible de charger cette évaluation. Le lien est peut-être expiré ou désactivé par l'enseignant."
      )
    );
  }
}

export async function saveEvaluationInPb(ev) {
  const teacher = getCurrentTeacher();
  if (!teacher) {
    throw new Error('Connexion requise pour enregistrer sur PocketBase.');
  }
  const payload = evaluationToPbPayload(ev, teacher.id);

  try {
    let savedRecord;
    if (ev.pbSynced && isValidRecordId(ev.id)) {
      savedRecord = await pbClient.collection('evaluations').update(ev.id, payload);
    } else {
      savedRecord = await pbClient.collection('evaluations').create(payload);
    }
    if (!savedRecord || !savedRecord.id) {
      throw new Error(`Serveur PocketBase introuvable à l'adresse ${pbClient.baseURL}.`);
    }
    ev.id = savedRecord.id;
    ev.owner = savedRecord.owner;
    if (typeof savedRecord.is_shared === 'boolean') {
      ev.isActive = savedRecord.is_shared;
    }
    ev.pbSynced = true;
    ev.updatedAt = savedRecord.updated || new Date().toISOString();
    return ev;
  } catch (err) {
    throw new Error(formatPocketBaseError(err, "Erreur lors de l'enregistrement sur PocketBase."));
  }
}

export async function toggleEvaluationShareInPb(ev, isActive) {
  const teacher = getCurrentTeacher();
  if (!teacher) {
    throw new Error('Connexion requise pour modifier le partage.');
  }
  const desired = Boolean(isActive);
  const prevActive = Boolean(ev.isActive);

  if (!ev.pbSynced || !isValidRecordId(ev.id)) {
    ev.isActive = desired;
    try {
      await saveEvaluationInPb(ev);
      if (ev.isActive !== desired) {
        ev.isActive = prevActive;
        throw new Error(
          'Le champ booléen « is_shared » semble manquant dans la collection PocketBase « evaluations ».'
        );
      }
      return ev;
    } catch (err) {
      ev.isActive = prevActive;
      throw err;
    }
  }

  try {
    const updated = await pbClient.collection('evaluations').update(ev.id, {
      is_shared: desired,
    });
    if (!updated || !updated.id) {
      throw new Error(`Serveur PocketBase introuvable à l'adresse ${pbClient.baseURL}.`);
    }
    if (typeof updated.is_shared !== 'boolean') {
      throw new Error(
        'Le champ booléen « is_shared » est absent de la collection PocketBase « evaluations ».'
      );
    }
    ev.isActive = updated.is_shared;
    ev.updatedAt = updated.updated || new Date().toISOString();
    return ev;
  } catch (err) {
    throw new Error(formatPocketBaseError(err, 'Impossible de modifier le statut de partage.'));
  }
}

export async function deleteEvaluationInPb(evalId) {
  if (!isValidRecordId(evalId)) return;
  try {
    await pbClient.collection('evaluations').delete(evalId);
  } catch (err) {
    if (err?.status === 404) return;
    throw new Error(formatPocketBaseError(err, 'Impossible de supprimer cette évaluation.'));
  }
}

/* ==================== SUBMISSIONS (COLLÈGUES) ==================== */

export function buildSubmissionPayload(ev, evaluatorName) {
  const stats = computeEvaluationStats(ev);
  const gradedStudents = ev.students
    .filter((s) => {
      const isAbsent = Boolean(s.absent);
      const hasGrades = Object.values(s.grades || {}).some((g) => isValidGrade(g));
      const hasNote = Boolean(String(s.note || '').trim());
      const hasMalus = Number(s.malus) !== 0 || Boolean(String(s.malusComment || '').trim());
      return isAbsent || hasGrades || hasNote || hasMalus;
    })
    .map((s) => {
      const isAbsent = Boolean(s.absent);
      return {
        id: s.id,
        studentNumber: s.studentNumber || '',
        name: s.name || '',
        group: s.group || '',
        subgroup: s.subgroup || '',
        absent: isAbsent,
        absentDate: isAbsent ? sanitizeIsoDate(s.absentDate) : '',
        grades: isAbsent ? {} : { ...s.grades },
        note: String(s.note || ''),
        malus: isAbsent ? 0 : sanitizePoints(s.malus),
        malusComment: isAbsent ? '' : String(s.malusComment || ''),
      };
    });

  const subgroupNotes = {};
  if (ev.subgroupNotes && typeof ev.subgroupNotes === 'object') {
    for (const [k, v] of Object.entries(ev.subgroupNotes)) {
      if (String(v || '').trim()) {
        subgroupNotes[k] = String(v);
      }
    }
  }

  const subgroupMalus = {};
  if (ev.subgroupMalus && typeof ev.subgroupMalus === 'object') {
    for (const [k, v] of Object.entries(ev.subgroupMalus)) {
      const pts = sanitizePoints(v?.points);
      const comment = String(v?.comment || '');
      if (pts !== 0 || comment.trim()) {
        subgroupMalus[k] = { points: pts, comment };
      }
    }
  }

  return {
    evaluation: ev.id,
    candidate_name: String(evaluatorName || '').trim().slice(0, 150),
    score: stats.avg !== null ? Number(stats.avg) : 0,
    answers: {
      students: gradedStudents,
      subgroupNotes,
      subgroupMalus,
      completedCount: stats.completed,
      totalCount: stats.total,
      absentCount: stats.absentCount,
      submittedAt: new Date().toISOString(),
    },
  };
}

export async function submitColleagueEvaluationInPb(ev, evaluatorName) {
  const cleanName = String(evaluatorName || '').trim();
  if (!cleanName) {
    throw new Error('Veuillez renseigner votre nom avant de soumettre vos évaluations.');
  }
  if (!isValidRecordId(ev?.id)) {
    throw new Error("Identifiant d'évaluation invalide.");
  }

  const payload = buildSubmissionPayload(ev, cleanName);
  if (
    payload.answers.students.length === 0 &&
    Object.keys(payload.answers.subgroupNotes).length === 0 &&
    Object.keys(payload.answers.subgroupMalus).length === 0
  ) {
    throw new Error('Veuillez saisir au moins une note, une remarque ou une absence avant de soumettre.');
  }

  try {
    const created = await pbClient.collection('submissions').create(payload);
    if (!created || !created.id) {
      throw new Error(`Serveur PocketBase introuvable à l'adresse ${pbClient.baseURL}.`);
    }
    return created;
  } catch (err) {
    throw new Error(
      formatPocketBaseError(
        err,
        "Impossible d'envoyer vos évaluations. Le partage a peut-être été fermé par l'enseignant."
      )
    );
  }
}

export async function fetchSubmissionsInPb(evalId) {
  if (!isValidRecordId(evalId)) return [];
  try {
    const records = await pbClient.collection('submissions').getFullList({
      filter: pbClient.filter('evaluation = {:evalId}', { evalId }),
      sort: '-created',
    });
    return Array.isArray(records) ? records.filter((r) => r && r.id) : [];
  } catch (err) {
    throw new Error(formatPocketBaseError(err, 'Impossible de récupérer les évaluations reçues.'));
  }
}

export async function deleteSubmissionInPb(submissionId) {
  if (!isValidRecordId(submissionId)) return;
  try {
    await pbClient.collection('submissions').delete(submissionId);
  } catch (err) {
    throw new Error(formatPocketBaseError(err, 'Impossible de supprimer cette soumission.'));
  }
}

/* ==================== FALLBACK LOCAL POUR SUBMISSIONS (HORS-LIGNE) ==================== */

function readLocalSubmissionsMap() {
  try {
    const raw = localStorage.getItem(LOCAL_SUBMISSIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalSubmissionsMap(map) {
  try {
    localStorage.setItem(LOCAL_SUBMISSIONS_KEY, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function submitColleagueEvaluationLocally(ev, evaluatorName) {
  const cleanName = String(evaluatorName || '').trim();
  if (!cleanName) {
    throw new Error('Veuillez renseigner votre nom avant de soumettre vos évaluations.');
  }
  const payload = buildSubmissionPayload(ev, cleanName);
  if (
    payload.answers.students.length === 0 &&
    Object.keys(payload.answers.subgroupNotes).length === 0 &&
    Object.keys(payload.answers.subgroupMalus).length === 0
  ) {
    throw new Error('Veuillez saisir au moins une note, une remarque ou une absence avant de soumettre.');
  }
  const map = readLocalSubmissionsMap();
  const list = Array.isArray(map[ev.id]) ? map[ev.id] : [];
  const rec = {
    id: `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    created: new Date().toISOString(),
    ...payload,
  };
  list.unshift(rec);
  map[ev.id] = list;
  writeLocalSubmissionsMap(map);
  return rec;
}

export function fetchLocalSubmissions(evalId) {
  const map = readLocalSubmissionsMap();
  return Array.isArray(map[evalId]) ? map[evalId] : [];
}

export function deleteLocalSubmission(evalId, submissionId) {
  const map = readLocalSubmissionsMap();
  if (!Array.isArray(map[evalId])) return;
  map[evalId] = map[evalId].filter((s) => s.id !== submissionId);
  writeLocalSubmissionsMap(map);
}

/**
 * Fusionne en toute sécurité une soumission collègue dans l'évaluation du propriétaire.
 * Ne modifie JAMAIS les paramètres (titre, compétences, coefficients, barème).
 */
export function mergeSubmissionIntoEvaluation(ev, submission) {
  if (!ev || !submission?.answers || typeof submission.answers !== 'object') {
    return { updatedStudents: 0 };
  }

  const validCompIds = new Set(ev.competencies.map((c) => c.id));
  const incomingStudents = Array.isArray(submission.answers.students)
    ? submission.answers.students
    : [];

  let updatedStudents = 0;

  for (const inc of incomingStudents) {
    if (!inc || typeof inc !== 'object') continue;
    const target =
      ev.students.find((s) => s.id === inc.id) ||
      ev.students.find(
        (s) =>
          (inc.studentNumber && s.studentNumber === inc.studentNumber) ||
          (inc.name && s.name === inc.name && s.group === inc.group)
      );
    if (!target) continue;

    let changed = false;

    if (inc.absent === true) {
      markStudentAbsent(target, inc.absentDate);
      changed = true;
      if (typeof inc.note === 'string' && inc.note.trim()) {
        target.note = inc.note;
      }
      if (changed) updatedStudents++;
      continue;
    }

    const validIncomingGrades =
      inc.grades && typeof inc.grades === 'object'
        ? Object.entries(inc.grades).filter(
            ([compId, grade]) => validCompIds.has(compId) && isValidGrade(grade)
          )
        : [];
    const incMalus = sanitizePoints(inc.malus);

    if (target.absent && inc.absent === false && (validIncomingGrades.length > 0 || incMalus !== 0)) {
      markStudentPresent(target);
      changed = true;
    }

    if (!target.absent) {
      for (const [compId, grade] of validIncomingGrades) {
        target.grades[compId] = grade;
        changed = true;
      }

      if (incMalus !== 0) {
        target.malus = incMalus;
        changed = true;
      }
      if (typeof inc.malusComment === 'string' && inc.malusComment.trim()) {
        target.malusComment = inc.malusComment;
        changed = true;
      }
    }

    if (typeof inc.note === 'string' && inc.note.trim()) {
      target.note = inc.note;
      changed = true;
    }

    if (changed) updatedStudents++;
  }

  if (submission.answers.subgroupNotes && typeof submission.answers.subgroupNotes === 'object') {
    if (!ev.subgroupNotes) ev.subgroupNotes = {};
    for (const [key, val] of Object.entries(submission.answers.subgroupNotes)) {
      if (typeof val === 'string' && val.trim()) {
        ev.subgroupNotes[key] = val;
      }
    }
  }

  if (submission.answers.subgroupMalus && typeof submission.answers.subgroupMalus === 'object') {
    if (!ev.subgroupMalus) ev.subgroupMalus = {};
    for (const [key, entry] of Object.entries(submission.answers.subgroupMalus)) {
      if (!entry || typeof entry !== 'object') continue;
      const pts = sanitizePoints(entry.points);
      const comment = String(entry.comment || '');
      if (pts !== 0 || comment.trim()) {
        ev.subgroupMalus[key] = { points: pts, comment };
      }
    }
  }

  return { updatedStudents };
}
