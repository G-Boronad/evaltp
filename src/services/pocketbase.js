import PocketBase, { BaseAuthStore } from 'pocketbase';
import { EVALUATION_MODES, FIXED_SCALE } from '../core/constants.js';
import { isEvaluationShareExpired, normalizeEvaluation } from '../models/evaluation.js';
import { markStudentAbsent, markStudentPresent } from '../models/student.js';
import { computeStudentScore, countStudentEvaluated } from './scoring.js';
import { computeEvaluationStats } from './statistics.js';
import { formatDateDayFr, formatScoreFr, formatSignedPointsFr } from '../utils/formatting.js';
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

/**
 * Retourne true si l'URL utilise HTTP en clair vers un serveur distant (non-localhost).
 */
export function isInsecureRemoteHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1' && host !== '[::1]';
  } catch {
    return false;
  }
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

/**
 * Supprime définitivement le compte enseignant connecté dans PocketBase
 * (les évaluations et soumissions liées sont supprimées en cascade selon le schéma).
 */
export async function deleteCurrentTeacherAccount() {
  const teacher = getCurrentTeacher();
  if (!teacher || !isValidRecordId(teacher.id)) {
    throw new Error('Aucun compte enseignant connecté.');
  }
  try {
    await pbClient.collection('users').delete(teacher.id);
    pbClient.authStore.clear();
  } catch (err) {
    throw new Error(
      formatPocketBaseError(
        err,
        'Impossible de supprimer le compte. Vérifiez que la règle Delete de la collection « users » autorise un utilisateur à supprimer son propre compte (id = @request.auth.id).'
      )
    );
  }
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
      shareExpiresAt: ev.settings?.shareExpiresAt || '',
      sharePinHash: ev.settings?.sharePinHash || '',
      sharePinSalt: ev.settings?.sharePinSalt || '',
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
      shareExpiresAt: settings.shareExpiresAt || '',
      sharePinHash: settings.sharePinHash || '',
      sharePinSalt: settings.sharePinSalt || '',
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
    const isOwnerViewing = pbClient.authStore.isValid && pbClient.authStore.record?.id === ev.owner;
    if (!ev.isActive && !isOwnerViewing) {
      throw new Error("Cette évaluation n'est plus ouverte au partage.");
    }
    if (ev.isActive && isEvaluationShareExpired(ev) && !isOwnerViewing) {
      throw new Error(
        "Ce lien de partage a expiré. Demandez à l'enseignant responsable de le prolonger ou de le réactiver."
      );
    }
    return ev;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('ouverte au partage') ||
        err.message.includes('a expiré') ||
        err.message.includes('Serveur PocketBase introuvable'))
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
      settings: {
        maxScore: ev.settings?.maxScore ?? 20,
        scale: { ...FIXED_SCALE },
        shareExpiresAt: ev.settings?.shareExpiresAt || '',
        sharePinHash: ev.settings?.sharePinHash || '',
        sharePinSalt: ev.settings?.sharePinSalt || '',
      },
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

function findMatchingStudent(students, inc) {
  if (!Array.isArray(students) || !inc || typeof inc !== 'object') return null;
  return (
    students.find((s) => s.id === inc.id) ||
    students.find(
      (s) =>
        (inc.studentNumber && s.studentNumber === inc.studentNumber) ||
        (inc.name && s.name === inc.name && s.group === inc.group)
    ) ||
    null
  );
}

function hasStudentAnyData(stu, validCompIds) {
  if (!stu) return false;
  if (stu.absent) return true;
  if (String(stu.note || '').trim()) return true;
  if (sanitizePoints(stu.malus) !== 0) return true;
  if (String(stu.malusComment || '').trim()) return true;
  if (stu.grades && typeof stu.grades === 'object') {
    for (const [compId, g] of Object.entries(stu.grades)) {
      if ((!validCompIds || validCompIds.has(compId)) && isValidGrade(g)) {
        return true;
      }
    }
  }
  return false;
}

function hasStudentChangedFromBaseline(currentStu, baselineStu, validCompIds) {
  if (!baselineStu) {
    return hasStudentAnyData(currentStu, validCompIds);
  }

  const curAbsent = Boolean(currentStu.absent);
  const baseAbsent = Boolean(baselineStu.absent);
  if (curAbsent !== baseAbsent) return true;

  if (curAbsent && sanitizeIsoDate(currentStu.absentDate) !== sanitizeIsoDate(baselineStu.absentDate)) {
    return true;
  }

  if (String(currentStu.note || '').trim() !== String(baselineStu.note || '').trim()) {
    return true;
  }

  if (!curAbsent) {
    if (sanitizePoints(currentStu.malus) !== sanitizePoints(baselineStu.malus)) {
      return true;
    }
    if (String(currentStu.malusComment || '').trim() !== String(baselineStu.malusComment || '').trim()) {
      return true;
    }
    for (const compId of validCompIds) {
      const curG = isValidGrade(currentStu.grades?.[compId]) ? currentStu.grades[compId] : '';
      const baseG = isValidGrade(baselineStu.grades?.[compId]) ? baselineStu.grades[compId] : '';
      if (curG !== baseG) return true;
    }
  }

  return false;
}

export function buildSubmissionPayload(ev, evaluatorName, baselineEv = null) {
  const validCompIds = new Set((ev.competencies || []).map((c) => c.id));
  const stats = computeEvaluationStats(ev);
  const hasBaseline = Boolean(baselineEv && Array.isArray(baselineEv.students));

  const selectedStudents = ev.students.filter((s) => {
    if (hasBaseline) {
      const baseStu = findMatchingStudent(baselineEv.students, s);
      return hasStudentChangedFromBaseline(s, baseStu, validCompIds);
    }
    return hasStudentAnyData(s, validCompIds);
  });

  const gradedStudents = selectedStudents.map((s) => {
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
      const trimmed = String(v || '').trim();
      if (!trimmed) continue;
      if (hasBaseline) {
        const baseTrimmed = String(baselineEv.subgroupNotes?.[k] || '').trim();
        if (trimmed === baseTrimmed) continue;
      }
      subgroupNotes[k] = String(v);
    }
  }

  const subgroupMalus = {};
  if (ev.subgroupMalus && typeof ev.subgroupMalus === 'object') {
    for (const [k, v] of Object.entries(ev.subgroupMalus)) {
      const pts = sanitizePoints(v?.points);
      const comment = String(v?.comment || '');
      if (pts === 0 && !comment.trim()) continue;
      if (hasBaseline) {
        const baseEntry = baselineEv.subgroupMalus?.[k];
        const basePts = sanitizePoints(baseEntry?.points);
        const baseComment = String(baseEntry?.comment || '').trim();
        if (pts === basePts && comment.trim() === baseComment) continue;
      }
      subgroupMalus[k] = { points: pts, comment };
    }
  }

  let submittedScore = stats.avg !== null ? Number(stats.avg) : 0;
  if (hasBaseline) {
    const subScores = selectedStudents
      .map((s) => computeStudentScore(ev, s))
      .filter((v) => v !== null);
    submittedScore =
      subScores.length > 0
        ? Number((subScores.reduce((a, b) => a + b, 0) / subScores.length).toFixed(2))
        : 0;
  }

  return {
    evaluation: ev.id,
    candidate_name: String(evaluatorName || '').trim().slice(0, 150),
    score: submittedScore,
    answers: {
      students: gradedStudents,
      subgroupNotes,
      subgroupMalus,
      deltaOnly: hasBaseline,
      completedCount: hasBaseline ? selectedStudents.filter((s) => !s.absent).length : stats.completed,
      totalCount: stats.total,
      absentCount: selectedStudents.filter((s) => s.absent).length,
      submittedAt: new Date().toISOString(),
    },
  };
}

export async function submitColleagueEvaluationInPb(ev, evaluatorName, baselineEv = null) {
  const cleanName = String(evaluatorName || '').trim();
  if (!cleanName) {
    throw new Error('Veuillez renseigner votre nom avant de soumettre vos évaluations.');
  }
  if (!isValidRecordId(ev?.id)) {
    throw new Error("Identifiant d'évaluation invalide.");
  }

  const payload = buildSubmissionPayload(ev, cleanName, baselineEv);
  if (
    payload.answers.students.length === 0 &&
    Object.keys(payload.answers.subgroupNotes).length === 0 &&
    Object.keys(payload.answers.subgroupMalus).length === 0
  ) {
    throw new Error(
      baselineEv
        ? "Aucune modification détectée par rapport à l'évaluation initiale. Saisissez au moins une note, une remarque ou une absence avant de soumettre."
        : 'Veuillez saisir au moins une note, une remarque ou une absence avant de soumettre.'
    );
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

export function submitColleagueEvaluationLocally(ev, evaluatorName, baselineEv = null) {
  const cleanName = String(evaluatorName || '').trim();
  if (!cleanName) {
    throw new Error('Veuillez renseigner votre nom avant de soumettre vos évaluations.');
  }
  const payload = buildSubmissionPayload(ev, cleanName, baselineEv);
  if (
    payload.answers.students.length === 0 &&
    Object.keys(payload.answers.subgroupNotes).length === 0 &&
    Object.keys(payload.answers.subgroupMalus).length === 0
  ) {
    throw new Error(
      baselineEv
        ? "Aucune modification détectée par rapport à l'évaluation initiale. Saisissez au moins une note, une remarque ou une absence avant de soumettre."
        : 'Veuillez saisir au moins une note, une remarque ou une absence avant de soumettre.'
    );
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

function formatStudentStateSummary(ev, stu) {
  if (!stu) return 'Non évalué';
  if (stu.absent) {
    const d = formatDateDayFr(stu.absentDate);
    return d ? `ABS (${d})` : 'ABS';
  }
  const parts = [];
  const score = computeStudentScore(ev, stu);
  const evalCount = countStudentEvaluated(ev, stu);
  const totalComp = (ev.competencies || []).length;

  if (score !== null) {
    parts.push(`${formatScoreFr(score)}/${ev.settings?.maxScore ?? 20}`);
  } else if (evalCount > 0) {
    parts.push(`${evalCount}/${totalComp} comp.`);
  }

  const malus = sanitizePoints(stu.malus);
  if (malus !== 0) {
    parts.push(`${formatSignedPointsFr(malus)} pt`);
  }

  if (String(stu.note || '').trim()) {
    parts.push('Remarque');
  }

  return parts.length ? parts.join(' • ') : 'Non évalué';
}

function applyIncomingStudentToTarget(target, inc, validCompIds) {
  let changed = false;

  if (inc.absent === true) {
    const nextDate = sanitizeIsoDate(inc.absentDate);
    if (!target.absent || sanitizeIsoDate(target.absentDate) !== nextDate) {
      markStudentAbsent(target, nextDate);
      changed = true;
    }
    if (typeof inc.note === 'string' && inc.note.trim() && inc.note !== target.note) {
      target.note = inc.note;
      changed = true;
    }
    return changed;
  }

  const validIncomingGrades =
    inc.grades && typeof inc.grades === 'object'
      ? Object.entries(inc.grades).filter(
          ([compId, grade]) => validCompIds.has(compId) && isValidGrade(grade)
        )
      : [];
  const incMalus = sanitizePoints(inc.malus);
  const incMalusComment = typeof inc.malusComment === 'string' ? inc.malusComment.trim() : '';

  if (target.absent && inc.absent === false && (validIncomingGrades.length > 0 || incMalus !== 0)) {
    markStudentPresent(target);
    changed = true;
  }

  if (!target.absent) {
    for (const [compId, grade] of validIncomingGrades) {
      if (target.grades[compId] !== grade) {
        target.grades[compId] = grade;
        changed = true;
      }
    }

    if (incMalus !== 0 && sanitizePoints(target.malus) !== incMalus) {
      target.malus = incMalus;
      changed = true;
    }
    if (incMalusComment && String(target.malusComment || '').trim() !== incMalusComment) {
      target.malusComment = inc.malusComment;
      changed = true;
    }
  }

  if (typeof inc.note === 'string' && inc.note.trim() && String(target.note || '').trim() !== inc.note.trim()) {
    target.note = inc.note;
    changed = true;
  }

  return changed;
}

/**
 * Analyse une soumission collègue par rapport à l'évaluation actuelle du propriétaire
 * pour distinguer les ajouts sans risque, les conflits potentiels (écrasement) et les éléments déjà identiques.
 */
export function analyzeSubmissionMerge(ev, submission) {
  const result = {
    newStudents: [],
    conflictStudents: [],
    unchangedStudents: [],
    newSubgroups: [],
    conflictSubgroups: [],
    unchangedSubgroups: [],
  };

  if (!ev || !submission?.answers || typeof submission.answers !== 'object') {
    return result;
  }

  const compMap = new Map((ev.competencies || []).map((c, idx) => [c.id, { comp: c, idx }]));
  const validCompIds = new Set(compMap.keys());
  const incomingStudents = Array.isArray(submission.answers.students)
    ? submission.answers.students
    : [];

  for (const inc of incomingStudents) {
    if (!inc || typeof inc !== 'object') continue;
    const target = findMatchingStudent(ev.students, inc);
    if (!target) continue;

    const diffs = [];
    let hasAnyChange = false;
    let hasConflict = false;
    const targetHadData = hasStudentAnyData(target, validCompIds);

    if (inc.absent === true) {
      const incDate = sanitizeIsoDate(inc.absentDate);
      const curDate = sanitizeIsoDate(target.absentDate);
      if (!target.absent) {
        hasAnyChange = true;
        if (targetHadData) hasConflict = true;
        diffs.push(
          `Statut : Présent → ABS${incDate ? ` (${formatDateDayFr(incDate)})` : ''}`
        );
      } else if (incDate && incDate !== curDate) {
        hasAnyChange = true;
        if (curDate) hasConflict = true;
        diffs.push(
          `Date d'absence : ${curDate ? formatDateDayFr(curDate) : '—'} → ${formatDateDayFr(incDate)}`
        );
      }

      const incNote = typeof inc.note === 'string' ? inc.note.trim() : '';
      const curNote = String(target.note || '').trim();
      if (incNote && incNote !== curNote) {
        hasAnyChange = true;
        if (curNote) hasConflict = true;
        diffs.push(curNote ? 'Remarque modifiée' : 'Remarque ajoutée');
      }
    } else {
      const validIncomingGrades =
        inc.grades && typeof inc.grades === 'object'
          ? Object.entries(inc.grades).filter(
              ([compId, grade]) => validCompIds.has(compId) && isValidGrade(grade)
            )
          : [];
      const incMalus = sanitizePoints(inc.malus);
      const incMalusComment = typeof inc.malusComment === 'string' ? inc.malusComment.trim() : '';
      const incNote = typeof inc.note === 'string' ? inc.note.trim() : '';

      const replacesAbsence =
        target.absent && inc.absent === false && (validIncomingGrades.length > 0 || incMalus !== 0);
      if (replacesAbsence) {
        hasAnyChange = true;
        hasConflict = true;
        diffs.push('Statut : ABS → Présent');
      }

      if (!target.absent || replacesAbsence) {
        let addedGrades = 0;
        const overwrittenGrades = [];

        for (const [compId, grade] of validIncomingGrades) {
          const curGrade =
            !target.absent && isValidGrade(target.grades?.[compId]) ? target.grades[compId] : '';
          if (curGrade !== grade) {
            hasAnyChange = true;
            if (curGrade) {
              hasConflict = true;
              const info = compMap.get(compId);
              const shortLabel = info ? `C${info.idx + 1}` : 'Comp.';
              overwrittenGrades.push(`${shortLabel} : ${curGrade} → ${grade}`);
            } else {
              addedGrades++;
            }
          }
        }

        if (overwrittenGrades.length > 0) {
          const shown = overwrittenGrades.slice(0, 3);
          diffs.push(...shown);
          if (overwrittenGrades.length > 3) {
            diffs.push(`+${overwrittenGrades.length - 3} autre(s) compétence(s)`);
          }
        }
        if (addedGrades > 0) {
          diffs.push(`${addedGrades} compétence(s) complétée(s)`);
        }

        const curMalus = !target.absent ? sanitizePoints(target.malus) : 0;
        if (incMalus !== 0 && incMalus !== curMalus) {
          hasAnyChange = true;
          if (curMalus !== 0) hasConflict = true;
          diffs.push(
            `Bonus/Malus : ${curMalus !== 0 ? formatSignedPointsFr(curMalus) : '0'} → ${formatSignedPointsFr(incMalus)}`
          );
        }

        const curMC = !target.absent ? String(target.malusComment || '').trim() : '';
        if (incMalusComment && incMalusComment !== curMC) {
          hasAnyChange = true;
          if (curMC) hasConflict = true;
          diffs.push(curMC ? 'Motif bonus/malus modifié' : 'Motif bonus/malus ajouté');
        }
      }

      const curNote = String(target.note || '').trim();
      if (incNote && incNote !== curNote) {
        hasAnyChange = true;
        if (curNote) hasConflict = true;
        diffs.push(curNote ? 'Remarque modifiée' : 'Remarque ajoutée');
      }
    }

    if (!hasAnyChange) {
      result.unchangedStudents.push({ studentId: target.id, name: target.name });
      continue;
    }

    // Simule l'état final de l'étudiant pour afficher la note résultante exacte
    const simulatedTarget = {
      ...target,
      grades: { ...(target.grades || {}) },
    };
    applyIncomingStudentToTarget(simulatedTarget, inc, validCompIds);

    const item = {
      studentId: target.id,
      name: target.name || inc.name || 'Étudiant',
      studentNumber: target.studentNumber || '',
      group: target.group || '',
      subgroup: target.subgroup || '',
      currentSummary: formatStudentStateSummary(ev, target),
      incomingSummary: formatStudentStateSummary(ev, simulatedTarget),
      diffs,
      isConflict: hasConflict,
    };

    if (hasConflict) {
      result.conflictStudents.push(item);
    } else {
      result.newStudents.push(item);
    }
  }

  // Analyse des notes et bonus/malus collectifs (sous-groupes)
  const incSgNotes =
    submission.answers.subgroupNotes && typeof submission.answers.subgroupNotes === 'object'
      ? submission.answers.subgroupNotes
      : {};
  const incSgMalus =
    submission.answers.subgroupMalus && typeof submission.answers.subgroupMalus === 'object'
      ? submission.answers.subgroupMalus
      : {};

  const sgKeys = new Set([...Object.keys(incSgNotes), ...Object.keys(incSgMalus)]);
  for (const key of sgKeys) {
    const incNote = typeof incSgNotes[key] === 'string' ? incSgNotes[key].trim() : '';
    const curNote = String(ev.subgroupNotes?.[key] || '').trim();

    const incM = incSgMalus[key];
    const incPts = incM && typeof incM === 'object' ? sanitizePoints(incM.points) : 0;
    const incMComment = incM && typeof incM === 'object' ? String(incM.comment || '').trim() : '';

    const curM = ev.subgroupMalus?.[key];
    const curPts = curM && typeof curM === 'object' ? sanitizePoints(curM.points) : 0;
    const curMComment = curM && typeof curM === 'object' ? String(curM.comment || '').trim() : '';

    const diffs = [];
    let hasAnyChange = false;
    let hasConflict = false;

    if (incNote && incNote !== curNote) {
      hasAnyChange = true;
      if (curNote) hasConflict = true;
      diffs.push(curNote ? 'Remarque collective modifiée' : 'Remarque collective ajoutée');
    }

    if ((incPts !== 0 || incMComment) && (incPts !== curPts || incMComment !== curMComment)) {
      hasAnyChange = true;
      if (curPts !== 0 || curMComment) hasConflict = true;
      if (incPts !== curPts) {
        diffs.push(
          `Bonus/Malus collectif : ${curPts !== 0 ? formatSignedPointsFr(curPts) : '0'} → ${formatSignedPointsFr(incPts)}`
        );
      } else {
        diffs.push('Motif bonus/malus collectif modifié');
      }
    }

    if (!hasAnyChange) {
      result.unchangedSubgroups.push({ key });
      continue;
    }

    const curParts = [];
    if (curPts !== 0) curParts.push(`${formatSignedPointsFr(curPts)} pt`);
    if (curNote) curParts.push('Remarque');
    const incParts = [];
    if (incPts !== 0) incParts.push(`${formatSignedPointsFr(incPts)} pt`);
    if (incNote) incParts.push('Remarque');

    const sgItem = {
      key,
      label: key.replace('::', ' • '),
      currentSummary: curParts.length ? curParts.join(' • ') : 'Vide',
      incomingSummary: incParts.length ? incParts.join(' • ') : 'Mis à jour',
      diffs,
      isConflict: hasConflict,
    };

    if (hasConflict) {
      result.conflictSubgroups.push(sgItem);
    } else {
      result.newSubgroups.push(sgItem);
    }
  }

  return result;
}

/**
 * Fusionne en toute sécurité une soumission collègue dans l'évaluation du propriétaire.
 * Ne modifie JAMAIS les paramètres (titre, compétences, coefficients, barème).
 * Peut filtrer précisément les étudiants / sous-groupes sélectionnés par l'enseignant.
 */
export function mergeSubmissionIntoEvaluation(ev, submission, options = {}) {
  if (!ev || !submission?.answers || typeof submission.answers !== 'object') {
    return { updatedStudents: 0, updatedSubgroups: 0 };
  }

  const selectedStudentIds =
    options.selectedStudentIds instanceof Set ? options.selectedStudentIds : null;
  const selectedSubgroupKeys =
    options.selectedSubgroupKeys instanceof Set ? options.selectedSubgroupKeys : null;

  const validCompIds = new Set(ev.competencies.map((c) => c.id));
  const incomingStudents = Array.isArray(submission.answers.students)
    ? submission.answers.students
    : [];

  let updatedStudents = 0;

  for (const inc of incomingStudents) {
    if (!inc || typeof inc !== 'object') continue;
    const target = findMatchingStudent(ev.students, inc);
    if (!target) continue;
    if (selectedStudentIds && !selectedStudentIds.has(target.id)) continue;

    if (applyIncomingStudentToTarget(target, inc, validCompIds)) {
      updatedStudents++;
    }
  }

  const touchedSubgroups = new Set();

  if (submission.answers.subgroupNotes && typeof submission.answers.subgroupNotes === 'object') {
    if (!ev.subgroupNotes) ev.subgroupNotes = {};
    for (const [key, val] of Object.entries(submission.answers.subgroupNotes)) {
      if (selectedSubgroupKeys && !selectedSubgroupKeys.has(key)) continue;
      if (typeof val === 'string' && val.trim() && String(ev.subgroupNotes[key] || '').trim() !== val.trim()) {
        ev.subgroupNotes[key] = val;
        touchedSubgroups.add(key);
      }
    }
  }

  if (submission.answers.subgroupMalus && typeof submission.answers.subgroupMalus === 'object') {
    if (!ev.subgroupMalus) ev.subgroupMalus = {};
    for (const [key, entry] of Object.entries(submission.answers.subgroupMalus)) {
      if (selectedSubgroupKeys && !selectedSubgroupKeys.has(key)) continue;
      if (!entry || typeof entry !== 'object') continue;
      const pts = sanitizePoints(entry.points);
      const comment = String(entry.comment || '');
      const cur = ev.subgroupMalus[key];
      const curPts = cur && typeof cur === 'object' ? sanitizePoints(cur.points) : 0;
      const curComment = cur && typeof cur === 'object' ? String(cur.comment || '').trim() : '';
      if ((pts !== 0 || comment.trim()) && (pts !== curPts || comment.trim() !== curComment)) {
        ev.subgroupMalus[key] = { points: pts, comment };
        touchedSubgroups.add(key);
      }
    }
  }

  return { updatedStudents, updatedSubgroups: touchedSubgroups.size };
}
