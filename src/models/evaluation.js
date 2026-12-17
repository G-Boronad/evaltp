import {
  COMPETENCY_SCOPES,
  DEFAULT_MAX_SCORE,
  EVALUATION_MODES,
  FIXED_SCALE,
} from '../core/constants.js';
import { deepClone, generateId } from '../utils/helpers.js';
import { sanitizePoints, sanitizePositiveNumber } from '../utils/validation.js';
import { normalizeCompetency } from './competency.js';
import { normalizeStudent } from './student.js';

export function normalizeEvaluation(raw) {
  const ev = raw || {};
  const mode =
    ev.mode === EVALUATION_MODES.SUBGROUP
      ? EVALUATION_MODES.SUBGROUP
      : EVALUATION_MODES.INDIVIDUAL;

  const competencies = Array.isArray(ev.competencies)
    ? ev.competencies.map((c, idx) => normalizeCompetency(c, idx, mode))
    : [];

  const students = Array.isArray(ev.students)
    ? ev.students.map((s) => normalizeStudent(s))
    : [];

  const subgroupMalus = {};
  if (ev.subgroupMalus && typeof ev.subgroupMalus === 'object') {
    Object.keys(ev.subgroupMalus).forEach((k) => {
      const entry = ev.subgroupMalus[k] || {};
      subgroupMalus[k] = {
        points: sanitizePoints(entry.points),
        comment: String(entry.comment || ''),
      };
    });
  }

  const rawSharedWith = ev.sharedWith ?? ev.shared_with;
  const sharedWith = Array.isArray(rawSharedWith)
    ? [...new Set(rawSharedWith.map((id) => String(id || '').trim()).filter(Boolean))]
    : [];

  const rawSharedGroups = ev.sharedGroups ?? ev.shared_groups;
  const sharedGroups = Array.isArray(rawSharedGroups)
    ? [...new Set(rawSharedGroups.map((g) => String(g || '').trim()).filter(Boolean))]
    : [];

  const shareExpiresAt =
    typeof (ev.shareExpiresAt ?? ev.share_expires_at ?? ev.settings?.shareExpiresAt) === 'string'
      ? String(ev.shareExpiresAt ?? ev.share_expires_at ?? ev.settings?.shareExpiresAt).trim()
      : '';

  const shareHideExisting =
    ev.shareHideExisting !== undefined
      ? Boolean(ev.shareHideExisting)
      : ev.share_hide_existing !== undefined
        ? Boolean(ev.share_hide_existing)
        : true;

  return {
    id: ev.id || generateId('eval'),
    title: String(ev.title || 'Évaluation TP'),
    mode,
    updatedAt: ev.updatedAt || new Date().toISOString(),
    isActive: Boolean(ev.isActive ?? ev.is_shared ?? false),
    owner: String(ev.owner || ''),
    ownerName: typeof ev.ownerName === 'string' ? ev.ownerName.trim() : '',
    sharedWith,
    sharedGroups,
    shareHideExisting,
    shareExpiresAt,
    pbSynced: Boolean(ev.pbSynced),
    competencies,
    students,
    subgroupNotes:
      ev.subgroupNotes && typeof ev.subgroupNotes === 'object'
        ? { ...ev.subgroupNotes }
        : {},
    subgroupMalus,
    settings: {
      maxScore: sanitizePositiveNumber(ev.settings?.maxScore, DEFAULT_MAX_SCORE),
      scale: { ...FIXED_SCALE },
    },
  };
}

export function isEvaluationShareExpired(ev) {
  const expiresAt = ev?.shareExpiresAt || ev?.settings?.shareExpiresAt;
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  if (Number.isNaN(ts)) return false;
  return Date.now() > ts;
}

export function createEvaluation(data) {
  return normalizeEvaluation({
    ...data,
    id: data?.id || generateId('eval'),
    updatedAt: data?.updatedAt || new Date().toISOString(),
  });
}

export function duplicateEvaluation(orig, { keepStudentScores = false } = {}) {
  const cloned = deepClone(orig);
  const students = Array.isArray(cloned.students)
    ? keepStudentScores
      ? cloned.students
      : cloned.students.map((s) => ({
          ...s,
          grades: {},
          note: '',
          malus: 0,
          malusComment: '',
          absent: false,
          absentDate: '',
        }))
    : [];

  return normalizeEvaluation({
    ...cloned,
    id: generateId('eval'),
    title: `${orig.title} (copie)`,
    isActive: false,
    owner: '',
    ownerName: '',
    sharedWith: [],
    sharedGroups: [],
    shareHideExisting: true,
    shareExpiresAt: '',
    pbSynced: false,
    students,
    subgroupNotes: keepStudentScores ? cloned.subgroupNotes || {} : {},
    subgroupMalus: keepStudentScores ? cloned.subgroupMalus || {} : {},
    updatedAt: new Date().toISOString(),
  });
}

export function cleanupRemovedCompetencyGrades(ev) {
  const validCompIds = new Set(ev.competencies.map((c) => c.id));
  for (const stu of ev.students) {
    Object.keys(stu.grades).forEach((cid) => {
      if (!validCompIds.has(cid)) {
        delete stu.grades[cid];
      }
    });
  }
}

export function createDemoEvaluations() {
  const c1 = generateId('comp');
  const c2 = generateId('comp');
  const c3 = generateId('comp');
  const c4 = generateId('comp');

  const eval1 = normalizeEvaluation({
    id: generateId('eval'),
    title: 'TP1 Chimie — Titrage pH-métrique (BUT1)',
    mode: EVALUATION_MODES.INDIVIDUAL,
    updatedAt: new Date().toISOString(),
    competencies: [
      { id: c1, name: 'Préparation de la verrerie', coef: 1, scope: COMPETENCY_SCOPES.INDIVIDUAL },
      { id: c2, name: 'Réalisation du titrage', coef: 2, scope: COMPETENCY_SCOPES.INDIVIDUAL },
      { id: c3, name: 'Exploitation de la courbe', coef: 1.5, scope: COMPETENCY_SCOPES.INDIVIDUAL },
      { id: c4, name: 'Sécurité & rangement', coef: 0.5, scope: COMPETENCY_SCOPES.INDIVIDUAL },
    ],
    students: [
      {
        id: generateId('stu'),
        group: 'Groupe A',
        studentNumber: '2250014',
        name: 'ALVAREZ Camille',
        grades: { [c1]: 'A', [c2]: 'B', [c3]: 'A', [c4]: 'A' },
        note: 'Très bonne autonomie.',
        malus: 0.5,
        malusComment: 'Aide apportée au rangement collectif',
      },
      {
        id: generateId('stu'),
        group: 'Groupe A',
        studentNumber: '2250028',
        name: 'BOUCHER Maxime',
        grades: { [c1]: 'B', [c2]: 'C', [c3]: 'B', [c4]: 'A' },
        note: '',
        malus: 0,
        malusComment: '',
      },
      {
        id: generateId('stu'),
        group: 'Groupe A',
        studentNumber: '2250041',
        name: 'CARPENTIER Inès',
        grades: { [c1]: 'A', [c2]: 'B' },
        note: '',
        malus: 0,
        malusComment: '',
      },
      {
        id: generateId('stu'),
        group: 'Groupe B',
        studentNumber: '2250053',
        name: 'DELACROIX Enzo',
        grades: { [c1]: 'C', [c2]: 'D', [c3]: 'C', [c4]: 'B' },
        note: 'Revoir le rinçage de la burette.',
        malus: -1,
        malusComment: 'Oubli des lunettes de protection',
      },
      {
        id: generateId('stu'),
        group: 'Groupe B',
        studentNumber: '2250067',
        name: 'FOURNIER Sarah',
        grades: {},
        note: '',
        malus: 0,
        malusComment: '',
      },
    ],
    settings: { maxScore: 20 },
  });

  const sc1 = generateId('comp');
  const sc2 = generateId('comp');
  const sc3 = generateId('comp');
  const sc4 = generateId('comp');

  const eval2 = normalizeEvaluation({
    id: generateId('eval'),
    title: 'TP Projet — Analyse microbiologique (BUT2)',
    mode: EVALUATION_MODES.SUBGROUP,
    updatedAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    competencies: [
      { id: sc1, name: 'Organisation du poste & stérilité', coef: 1.5, scope: COMPETENCY_SCOPES.COLLECTIVE },
      { id: sc2, name: 'Synthèse orale de l’équipe', coef: 1.5, scope: COMPETENCY_SCOPES.COLLECTIVE },
      { id: sc3, name: 'Geste technique individuel', coef: 2, scope: COMPETENCY_SCOPES.INDIVIDUAL },
      { id: sc4, name: 'Interprétation personnelle', coef: 1, scope: COMPETENCY_SCOPES.INDIVIDUAL },
    ],
    students: [
      {
        id: generateId('stu'),
        group: 'TP1',
        subgroup: 'GB3A_1',
        studentNumber: '2240112',
        name: 'GARNIER Léa',
        grades: { [sc1]: 'A', [sc2]: 'B', [sc3]: 'A', [sc4]: 'B' },
        note: 'Excellente maîtrise du geste.',
        malus: 0,
        malusComment: '',
      },
      {
        id: generateId('stu'),
        group: 'TP1',
        subgroup: 'GB3A_1',
        studentNumber: '2240118',
        name: 'HENRY Lucas',
        grades: { [sc1]: 'A', [sc2]: 'B', [sc3]: 'B', [sc4]: 'C' },
        note: '',
        malus: 0,
        malusComment: '',
      },
      {
        id: generateId('stu'),
        group: 'TP1',
        subgroup: 'GB3A_1',
        studentNumber: '2240125',
        name: 'JOLY Manon',
        grades: { [sc1]: 'A', [sc2]: 'B', [sc3]: 'A', [sc4]: 'A' },
        note: '',
        malus: 0.5,
        malusComment: 'Initiative pertinente sur les témoins',
      },
      {
        id: generateId('stu'),
        group: 'TP1',
        subgroup: 'GB3A_2',
        studentNumber: '2240131',
        name: 'LAURENT Noah',
        grades: { [sc1]: 'B', [sc2]: 'B' },
        note: '',
        malus: 0,
        malusComment: '',
      },
      {
        id: generateId('stu'),
        group: 'TP1',
        subgroup: 'GB3A_2',
        studentNumber: '2240139',
        name: 'MERCIER Clara',
        grades: { [sc1]: 'B', [sc2]: 'B' },
        note: '',
        malus: 0,
        malusComment: '',
      },
      {
        id: generateId('stu'),
        group: 'TP1',
        subgroup: 'GB3A_2',
        studentNumber: '2240144',
        name: 'MOREL Hugo',
        grades: { [sc1]: 'B', [sc2]: 'B' },
        note: '',
        malus: 0,
        malusComment: '',
      },
    ],
    subgroupNotes: {
      GB3A_1: 'Équipe très bien coordonnée, paillasse impeccable.',
    },
    subgroupMalus: {
      GB3A_1: { points: 0, comment: '' },
    },
    settings: { maxScore: 20 },
  });

  return [eval2, eval1];
}
