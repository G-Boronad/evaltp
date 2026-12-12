import { formatIsoDateDay } from '../utils/formatting.js';
import { generateId } from '../utils/helpers.js';
import { sanitizeIsoDate, sanitizePoints } from '../utils/validation.js';

export function createStudent({
  id,
  group = 'Groupe principal',
  subgroup = '',
  studentNumber = '',
  name = 'Étudiant sans nom',
  grades = {},
  note = '',
  malus = 0,
  malusComment = '',
  absent = false,
  absentDate = '',
} = {}) {
  const isAbsent = Boolean(absent);
  const cleanAbsentDate = isAbsent ? sanitizeIsoDate(absentDate) || formatIsoDateDay() : '';

  return {
    id: id || generateId('stu'),
    group: String(group || 'Groupe principal').trim() || 'Groupe principal',
    subgroup: String(subgroup || '').trim(),
    studentNumber: String(studentNumber || '').trim(),
    name: String(name || 'Étudiant sans nom').trim(),
    grades: isAbsent ? {} : grades && typeof grades === 'object' ? { ...grades } : {},
    note: String(note || ''),
    malus: isAbsent ? 0 : sanitizePoints(malus),
    malusComment: isAbsent ? '' : String(malusComment || ''),
    absent: isAbsent,
    absentDate: cleanAbsentDate,
  };
}

export function normalizeStudent(raw) {
  return createStudent(raw || {});
}

export function hasStudentEvaluationData(stu) {
  if (!stu) return false;
  const hasGrades = stu.grades && Object.keys(stu.grades).length > 0;
  const hasMalus = Number(stu.malus) !== 0 || Boolean(String(stu.malusComment || '').trim());
  return hasGrades || hasMalus;
}

export function markStudentAbsent(stu, dateStr = '') {
  if (!stu) return;
  stu.absent = true;
  stu.absentDate = sanitizeIsoDate(dateStr) || formatIsoDateDay();
  // Annule son évaluation (notes et bonus/malus)
  stu.grades = {};
  stu.malus = 0;
  stu.malusComment = '';
}

export function markStudentPresent(stu) {
  if (!stu) return;
  stu.absent = false;
  stu.absentDate = '';
}

export function getSubgroupKey(student) {
  const sg = (student?.subgroup || '').trim();
  return sg || `Sans_sous_groupe_${student?.group || 'G1'}`;
}
