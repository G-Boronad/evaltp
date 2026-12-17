/// <reference path="../pb_data/types.d.ts" />

// Liste les évaluations activement partagées avec l'utilisateur connecté (hors expirées).
routerAdd(
  'GET',
  '/api/evaltp/shared',
  function (e) {
    const utils = require(__hooks + '/evaltp_utils.js');
    const authId = e.auth ? e.auth.id : '';
    if (!authId) throw new UnauthorizedError('Authentification requise.');

    let records = [];
    try {
      records = $app.findRecordsByFilter(
        'evaluations',
        'is_shared = true && shared_with.id ?= {:uid}',
        '-updated',
        100,
        0,
        { uid: authId }
      );
    } catch (_) {
      records = [];
    }

    const items = [];
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      if (!rec || rec.getString('owner') === authId) continue;
      if (utils.isShareExpired(rec)) continue;

      const filtered = utils.filterEvaluationForColleague(rec, $app);
      items.push({
        id: filtered.id,
        title: filtered.title,
        mode: filtered.mode,
        updated: filtered.updated,
        ownerName: filtered.ownerName,
        shareExpiresAt: filtered.share_expires_at,
        sharedGroups: filtered.shared_groups,
        shareHideExisting: filtered.share_hide_existing,
        studentCount: filtered.students.length,
        competencyCount: Array.isArray(filtered.competencies) ? filtered.competencies.length : 0,
      });
    }

    return e.json(200, { items: items });
  },
  $apis.requireAuth('users')
);

// Récupère une évaluation partagée filtrée côté serveur (groupes + masquage notes existantes).
routerAdd(
  'GET',
  '/api/evaltp/shared/{id}',
  function (e) {
    const utils = require(__hooks + '/evaltp_utils.js');
    const authId = e.auth ? e.auth.id : '';
    const evalId = String(e.request.pathValue('id') || '').trim();
    if (!authId) throw new UnauthorizedError('Authentification requise.');
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(evalId)) {
      throw new BadRequestError("Identifiant d'évaluation invalide.");
    }

    let record;
    try {
      record = $app.findRecordById('evaluations', evalId);
    } catch (_) {
      throw new NotFoundError('Évaluation introuvable ou accès refusé.');
    }

    const isOwner = record.getString('owner') === authId;
    const sharedWith = record.getStringSlice('shared_with') || [];
    const isInvited = sharedWith.indexOf(authId) !== -1;

    if (!isOwner) {
      if (!record.getBool('is_shared') || !isInvited) {
        throw new ForbiddenError("Vous n'êtes pas autorisé à accéder à cette évaluation.");
      }
      if (utils.isShareExpired(record)) {
        throw new ForbiddenError('Le partage de cette évaluation a expiré.');
      }
    }

    return e.json(200, utils.filterEvaluationForColleague(record, $app));
  },
  $apis.requireAuth('users')
);

// Liste les collègues invités sur une évaluation (propriétaire uniquement).
routerAdd(
  'GET',
  '/api/evaltp/evaluations/{id}/collaborators',
  function (e) {
    const utils = require(__hooks + '/evaltp_utils.js');
    const authId = e.auth ? e.auth.id : '';
    const evalId = String(e.request.pathValue('id') || '').trim();
    let record;
    try {
      record = $app.findRecordById('evaluations', evalId);
    } catch (_) {
      throw new NotFoundError('Évaluation introuvable.');
    }
    if (record.getString('owner') !== authId) {
      throw new ForbiddenError('Action réservée au propriétaire.');
    }

    const ids = record.getStringSlice('shared_with') || [];
    return e.json(200, { items: utils.listCollaboratorRecords($app, ids) });
  },
  $apis.requireAuth('users')
);

// Invite un collègue existant par adresse email exacte (propriétaire uniquement).
routerAdd(
  'POST',
  '/api/evaltp/evaluations/{id}/collaborators',
  function (e) {
    const utils = require(__hooks + '/evaltp_utils.js');
    const authId = e.auth ? e.auth.id : '';
    const evalId = String(e.request.pathValue('id') || '').trim();

    let record;
    try {
      record = $app.findRecordById('evaluations', evalId);
    } catch (_) {
      throw new NotFoundError('Évaluation introuvable.');
    }
    if (record.getString('owner') !== authId) {
      throw new ForbiddenError('Action réservée au propriétaire.');
    }

    const info = e.requestInfo();
    const email = String((info && info.body && info.body.email) || '').trim().toLowerCase();
    if (!email || email.indexOf('@') === -1 || email.length > 254) {
      throw new BadRequestError('Veuillez indiquer une adresse email valide.');
    }

    let targetUser;
    try {
      targetUser = $app.findAuthRecordByEmail('users', email);
    } catch (_) {
      throw new NotFoundError(
        "Aucun compte enseignant trouvé pour cette adresse email. Le collègue doit d'abord créer un compte."
      );
    }

    if (targetUser.id === authId) {
      throw new BadRequestError('Vous êtes déjà propriétaire de cette évaluation.');
    }

    const current = record.getStringSlice('shared_with') || [];
    if (current.indexOf(targetUser.id) === -1) {
      if (current.length >= 50) {
        throw new BadRequestError('Nombre maximal de collègues invités atteint (50).');
      }
      current.push(targetUser.id);
      record.set('shared_with', current);
      $app.save(record);
    }

    return e.json(200, {
      added: {
        id: targetUser.id,
        name: targetUser.getString('name') || targetUser.getString('email') || 'Collègue',
        email: targetUser.getString('email') || '',
      },
      items: utils.listCollaboratorRecords($app, current),
    });
  },
  $apis.requireAuth('users')
);

// Révoque l'accès d'un collègue invité (propriétaire uniquement).
routerAdd(
  'DELETE',
  '/api/evaltp/evaluations/{id}/collaborators/{userId}',
  function (e) {
    const utils = require(__hooks + '/evaltp_utils.js');
    const authId = e.auth ? e.auth.id : '';
    const evalId = String(e.request.pathValue('id') || '').trim();
    const targetUserId = String(e.request.pathValue('userId') || '').trim();

    let record;
    try {
      record = $app.findRecordById('evaluations', evalId);
    } catch (_) {
      throw new NotFoundError('Évaluation introuvable.');
    }
    if (record.getString('owner') !== authId) {
      throw new ForbiddenError('Action réservée au propriétaire.');
    }

    const current = record.getStringSlice('shared_with') || [];
    const next = [];
    for (let i = 0; i < current.length; i++) {
      if (current[i] !== targetUserId) next.push(current[i]);
    }
    record.set('shared_with', next);
    $app.save(record);

    return e.json(200, { items: utils.listCollaboratorRecords($app, next) });
  },
  $apis.requireAuth('users')
);

// Désactive automatiquement côté serveur les partages expirés (toutes les heures).
cronAdd('evaltp_expire_shares', '0 * * * *', function () {
  try {
    const expired = $app.findRecordsByFilter(
      'evaluations',
      'is_shared = true && share_expires_at != "" && share_expires_at <= @now',
      '',
      500,
      0
    );
    for (let i = 0; i < expired.length; i++) {
      const rec = expired[i];
      rec.set('is_shared', false);
      $app.save(rec);
    }
  } catch (err) {
    console.error('[evaltp_expire_shares]', err);
  }
});

// Purge automatique optionnelle selon la durée de conservation (EVALTP_RETENTION_DAYS).
cronAdd('evaltp_retention_cleanup', '30 3 * * *', function () {
  const days = Number($os.getenv('EVALTP_RETENTION_DAYS') || '0');
  if (!days || days <= 0) return;
  try {
    const cutoff = new Date(Date.now() - days * 86400 * 1000)
      .toISOString()
      .replace('T', ' ');
    const stale = $app.findRecordsByFilter(
      'evaluations',
      'updated < {:cutoff}',
      '',
      500,
      0,
      { cutoff: cutoff }
    );
    for (let i = 0; i < stale.length; i++) {
      $app.delete(stale[i]);
    }
  } catch (err) {
    console.error('[evaltp_retention_cleanup]', err);
  }
});
