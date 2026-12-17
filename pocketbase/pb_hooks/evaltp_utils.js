function readJsonField(record, field, fallback) {
  try {
    const raw = record.getString(field);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  } catch (_) {
    return fallback;
  }
}

function isShareExpired(record) {
  try {
    const dt = record.getDateTime('share_expires_at');
    if (!dt || dt.isZero()) return false;
    return dt.time().unix() <= Math.floor(Date.now() / 1000);
  } catch (_) {
    return false;
  }
}

function getSubgroupKey(student) {
  const sg = String((student && student.subgroup) || '').trim();
  return sg || 'Sans_sous_groupe_' + ((student && student.group) || 'G1');
}

function formatShareExpiresIso(record) {
  try {
    const dt = record.getDateTime('share_expires_at');
    if (!dt || dt.isZero()) return '';
    return new Date(dt.time().unix() * 1000).toISOString();
  } catch (_) {
    return '';
  }
}

function listCollaboratorRecords(app, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const unique = [];
  for (let i = 0; i < ids.length; i++) {
    const id = String(ids[i] || '').trim();
    if (id && unique.indexOf(id) === -1) unique.push(id);
  }
  if (unique.length === 0) return [];
  let users = [];
  try {
    users = app.findRecordsByIds('users', unique);
  } catch (_) {
    users = [];
  }
  const byId = {};
  for (let i = 0; i < users.length; i++) {
    const u = users[i];
    if (u) byId[u.id] = u;
  }
  const result = [];
  for (let i = 0; i < unique.length; i++) {
    const u = byId[unique[i]];
    if (u) {
      result.push({
        id: u.id,
        name: u.getString('name') || u.getString('email') || 'Collègue',
        email: u.getString('email') || '',
      });
    }
  }
  return result;
}

function filterEvaluationForColleague(record, app) {
  const allStudents = readJsonField(record, 'students', []);
  const allSubgroupNotes = readJsonField(record, 'subgroupNotes', {});
  const allSubgroupMalus = readJsonField(record, 'subgroupMalus', {});
  const sharedGroupsRaw = readJsonField(record, 'shared_groups', []);
  const sharedGroups = Array.isArray(sharedGroupsRaw)
    ? sharedGroupsRaw.map(function (g) { return String(g || '').trim(); }).filter(Boolean)
    : [];
  const hideExisting = Boolean(record.getBool('share_hide_existing'));

  const groupSet = {};
  for (let i = 0; i < sharedGroups.length; i++) {
    groupSet[sharedGroups[i]] = true;
  }
  const restrictGroups = sharedGroups.length > 0;

  const allowedSubgroups = {};
  const filteredStudents = [];
  for (let i = 0; i < allStudents.length; i++) {
    const s = allStudents[i];
    if (!s || typeof s !== 'object') continue;
    const grp = String(s.group || '').trim();
    if (restrictGroups && !groupSet[grp]) continue;
    allowedSubgroups[getSubgroupKey(s)] = true;
    if (hideExisting) {
      filteredStudents.push({
        id: s.id,
        group: s.group || 'Groupe principal',
        subgroup: s.subgroup || '',
        studentNumber: s.studentNumber || '',
        name: s.name || '',
        grades: {},
        note: '',
        malus: 0,
        malusComment: '',
        absent: false,
        absentDate: '',
      });
    } else {
      filteredStudents.push(s);
    }
  }

  const subgroupNotes = {};
  const subgroupMalus = {};
  if (!hideExisting) {
    if (allSubgroupNotes && typeof allSubgroupNotes === 'object') {
      const keys = Object.keys(allSubgroupNotes);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (!restrictGroups || allowedSubgroups[k]) {
          subgroupNotes[k] = allSubgroupNotes[k];
        }
      }
    }
    if (allSubgroupMalus && typeof allSubgroupMalus === 'object') {
      const keys = Object.keys(allSubgroupMalus);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (!restrictGroups || allowedSubgroups[k]) {
          subgroupMalus[k] = allSubgroupMalus[k];
        }
      }
    }
  }

  let ownerName = 'Enseignant responsable';
  try {
    const owner = app.findRecordById('users', record.getString('owner'));
    if (owner) {
      ownerName = owner.getString('name') || 'Enseignant responsable';
    }
  } catch (_) {
    // Ignore missing owner
  }

  const rawSettings = readJsonField(record, 'settings', {});
  return {
    id: record.id,
    title: record.getString('title'),
    mode: record.getString('mode') || 'individual',
    is_shared: true,
    owner: record.getString('owner'),
    ownerName: ownerName,
    share_expires_at: formatShareExpiresIso(record),
    shared_groups: sharedGroups,
    share_hide_existing: hideExisting,
    competencies: readJsonField(record, 'competencies', []),
    students: filteredStudents,
    subgroupNotes: subgroupNotes,
    subgroupMalus: subgroupMalus,
    settings: {
      maxScore: rawSettings && rawSettings.maxScore ? rawSettings.maxScore : 20,
      scale: rawSettings && rawSettings.scale ? rawSettings.scale : undefined,
    },
    created: record.getString('created'),
    updated: record.getString('updated'),
  };
}

module.exports = {
  readJsonField: readJsonField,
  isShareExpired: isShareExpired,
  formatShareExpiresIso: formatShareExpiresIso,
  listCollaboratorRecords: listCollaboratorRecords,
  filterEvaluationForColleague: filterEvaluationForColleague,
};
