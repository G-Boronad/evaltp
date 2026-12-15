# Déploiement d'ÉvalTP avec PocketBase

## 1. Compiler l'application web dans `pb_public/`

```bash
npm install
npm run build
rm -rf pb_public && cp -r dist pb_public
```

## 2. Démarrer PocketBase avec Docker

```bash
docker compose up -d
```

L'interface d'administration PocketBase est accessible sur : `http://votre-serveur:8090/_/`
L'application ÉvalTP est servie automatiquement sur : `http://votre-serveur:8090/`

## 3. Collections et règles API PocketBase

### Collection `evaluations`
Champs :
- `owner` (Relation vers `users`, Max select : 1)
- `title` (Text)
- `mode` (Text)
- `is_shared` (Bool)
- `competencies` (JSON)
- `students` (JSON)
- `subgroupNotes` (JSON)
- `subgroupMalus` (JSON)
- `settings` (JSON)

Règles API :
- **List** : `@request.auth.id = owner.id`
- **View** : `is_shared = true || @request.auth.id = owner.id`
- **Create** : `@request.auth.id != ""`
- **Update** : `@request.auth.id = owner.id`
- **Delete** : `@request.auth.id = owner.id`

### Collection `submissions`
Champs :
- `evaluation` (Relation vers `evaluations`, Max select : 1)
- `candidate_name` (Text)
- `answers` (JSON)
- `score` (Number)

Règles API :
- **List** : `@request.auth.id = evaluation.owner.id`
- **View** : `@request.auth.id = evaluation.owner.id`
- **Create** : `evaluation.is_shared = true`
- **Update** : Verrouillé (admin uniquement)
- **Delete** : `@request.auth.id = evaluation.owner.id`

Un fichier prêt à importer est disponible dans `pocketbase/pb_schema.json` (*Settings → Import collections*).

## 4. Développement local avec Vite

Si vous lancez PocketBase en local (`http://127.0.0.1:8090`) et Vite sur le port `3000`, définissez `VITE_POCKETBASE_URL="http://127.0.0.1:8090"` dans votre `.env` ou renseignez l'URL directement depuis l'écran de connexion de l'application.

## 5. Bonnes pratiques RGPD en production

- **HTTPS obligatoire** : placez PocketBase derrière un reverse proxy TLS (Caddy, Nginx, Traefik) afin que toutes les connexions utilisent `https://`.
- **Suppression de compte enseignant (Art. 17)** : dans la collection système `users`, vérifiez que la règle **Delete** vaut `id = @request.auth.id` pour permettre à chaque enseignant de supprimer son propre compte depuis la fenêtre *RGPD & Compte* (les évaluations et soumissions liées sont supprimées en cascade).
- **Inscriptions maîtrisées** : si le serveur est réservé à une équipe pédagogique précise, verrouillez la règle **Create** de la collection `users` (création des comptes par l'administrateur ou filtrage par domaine email de l'établissement).

