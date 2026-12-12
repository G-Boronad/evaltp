import { ALL_GROUPS_FILTER, GRADES } from '../core/constants.js';
import { getSubgroupKey } from '../models/student.js';
import { isValidGrade } from '../utils/validation.js';
import { computeStudentScore } from './scoring.js';

export function computeEvaluationStats(ev) {
  const totalAll = ev.students.length;
  let absentCount = 0;
  let completed = 0;
  let scoreSum = 0;

  for (const stu of ev.students) {
    if (stu.absent) {
      absentCount++;
      continue;
    }
    const sc = computeStudentScore(ev, stu);
    if (sc !== null) {
      completed++;
      scoreSum += sc;
    }
  }

  const total = totalAll - absentCount;
  const avg = completed > 0 ? scoreSum / completed : null;
  const pct = total > 0 ? Math.round((completed / total) * 100) : totalAll > 0 ? 100 : 0;
  return { total, totalAll, absentCount, completed, avg, pct };
}

export function getDistinctGroups(ev) {
  return Array.from(new Set(ev.students.map((s) => s.group)));
}

export function filterStudents(ev, { selectedGroup = ALL_GROUPS_FILTER, searchQuery = '' } = {}) {
  const q = String(searchQuery || '').trim().toLowerCase();
  return ev.students.filter((stu) => {
    if (selectedGroup !== ALL_GROUPS_FILTER && stu.group !== selectedGroup) {
      return false;
    }
    if (!q) return true;
    return (
      stu.name.toLowerCase().includes(q) ||
      stu.studentNumber.toLowerCase().includes(q) ||
      stu.group.toLowerCase().includes(q) ||
      stu.subgroup.toLowerCase().includes(q)
    );
  });
}

export function buildSubgroupsList(studentsSubset) {
  const map = new Map();
  for (const stu of studentsSubset) {
    const key = getSubgroupKey(stu);
    if (!map.has(key)) {
      map.set(key, {
        key,
        label: stu.subgroup || 'Sans sous-groupe',
        group: stu.group,
        members: [],
      });
    }
    map.get(key).members.push(stu);
  }
  return Array.from(map.values());
}

export function computeCompetencyDistribution(ev, groupFilter = ALL_GROUPS_FILTER) {
  const subset =
    groupFilter === ALL_GROUPS_FILTER
      ? ev.students
      : ev.students.filter((s) => s.group === groupFilter);

  const presentSubset = subset.filter((s) => !s.absent);
  const absentCount = subset.length - presentSubset.length;

  return ev.competencies.map((comp) => {
    const counts = { A: 0, B: 0, C: 0, D: 0, E: 0 };
    let evaluatedCount = 0;

    for (const stu of presentSubset) {
      const g = stu.grades[comp.id];
      if (isValidGrade(g)) {
        counts[g]++;
        evaluatedCount++;
      }
    }

    const pcts = {};
    for (const g of GRADES) {
      pcts[g] = evaluatedCount > 0 ? Math.round((counts[g] / evaluatedCount) * 100) : 0;
    }

    return {
      comp,
      evaluatedCount,
      totalStudents: presentSubset.length,
      absentCount,
      counts,
      pcts,
    };
  });
}
