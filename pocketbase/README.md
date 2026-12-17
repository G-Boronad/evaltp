# Déploiement d'ÉvalTP avec PocketBase (conforme RGPD)

## 1. Configurer les variables d'environnement (`.env`)

Copiez `.env.example` vers `.env` et renseignez les mentions légales de votre établissement (`VITE_CONTROLLER_NAME`, `VITE_CONTROLLER_ADDRESS`, `VITE_DPO_EMAIL`, `VITE_LEGAL_BASIS`, `VITE_HOSTING_LOCATION`, `VITE_RETENTION_PERIOD`, `VITE_INACTIVITY_TIMEOUT_MIN`).

## 2. Compiler l'application web dans `pb_public/`

```bash
npm install
npm run build
rm -rf pb_public && cp -r dist pb_public
```

## 3. Démarrer PocketBase avec Docker

```bash
docker compose up -d
```

Le `docker-compose.yml` lie PocketBase **uniquement sur `127.0.0.1:8090`** et monte `./pocketbase/pb_hooks` en lecture seule (`--hooksDir=/pb_hooks`).

Placez un reverse proxy HTTPS (Caddy, Nginx, Traefik) devant le port `8090`. Un exemple prêt à l'emploi avec en-têtes de sécurité (HSTS, CSP, `Referrer-Policy: no-referrer`, etc.) est fourni dans [`pocketbase/Caddyfile.example`](Caddyfile.example).

## 4. Collections, règles API et hooks serveur

Importez [`pocketbase/pb_schema.json`](pb_schema.json) dans l'interface d'administration PocketBase (*Settings → Import collections*).

### Collection `evaluations`
- **List / View / Delete** : `@request.auth.id = owner.id` (aucun accès anonyme).
- **Create** : `@request.auth.id != "" && @request.body.owner = @request.auth.id`.
- **Update** : `@request.auth.id = owner.id && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)`.
- Champs de partage : `is_shared` (Bool), `shared_with` (Relation multiple vers `users`), `share_expires_at` (Date), `shared_groups` (JSON), `share_hide_existing` (Bool).

### Collection `submissions`
- **List / View / Delete** : `@request.auth.id = evaluation.owner.id || @request.auth.id = evaluator.id`.
- **Create** : réservé aux comptes authentifiés invités (`evaluator = @request.auth.id`, `evaluation.is_shared = true`, invité ou propriétaire, partage non expiré).
- **Update** : verrouillé (`null`, admin uniquement).

### Hooks serveur (`pocketbase/pb_hooks/evaltp.pb.js`)
- `GET /api/evaltp/shared` : liste les évaluations partagées avec le compte connecté.
- `GET /api/evaltp/shared/{id}` : renvoie l'évaluation filtrée côté serveur (groupes autorisés et masquage des notes/remarques déjà saisies).
- `GET/POST/DELETE /api/evaltp/evaluations/{id}/collaborators` : gestion des collègues invités par adresse email (propriétaire uniquement, sans exposer l'annuaire `users`).
- **Tâches planifiées (cron)** :
  - Désactivation horaire automatique des partages expirés (`evaltp_expire_shares`).
  - Purge quotidienne optionnelle des évaluations inactives depuis `EVALTP_RETENTION_DAYS` jours (`evaltp_retention_cleanup`, désactivée par défaut à `0`).

## 5. Checklist RGPD sur la collection système `users`

Dans l'interface d'administration PocketBase (*Collections → users → API Rules / Options*) :
- **List / View** : `id = @request.auth.id` (empêche l'énumération des comptes enseignants).
- **Create** : verrouillez à `null` (création par l'admin) ou restreignez au domaine email de l'établissement (ex. `@request.body.email:lower ~ "%@univ-exemple.fr"`).
- **Update** : `id = @request.auth.id` (permet la rectification du nom et du mot de passe, Art. 16).
- **Delete** : `id = @request.auth.id` (permet la suppression de compte en cascade, Art. 17).
- **Mot de passe** : réglez la longueur minimale sur **12 caractères** côté PocketBase (cohérent avec le frontend et la CNIL).
- **Rate limiting** : activez le *Rate limiting* dans *Settings → Application* (recommandé pour `/api/collections/users/auth-with-password` et `/api/evaltp/`).
- **Journaux** : vérifiez la durée de rétention des logs dans *Settings → Logs* (7 jours par défaut) et réduisez la durée de vie du jeton d'authentification si souhaité.
- **SMTP** : configurez un serveur SMTP dans *Settings → Mail settings* si vous souhaitez activer la réinitialisation de mot de passe et la vérification d'email.
