# ÉvalTP — Évaluation par compétences 

**ÉvalTP** est une application web conçue pour les enseignants afin de préparer, conduire et exploiter des évaluations de TP, SAÉ ou oraux par compétences — sur ordinateur, tablette ou smartphone.

Elle permet de noter rapidement des étudiants **individuellement** ou **par sous-groupes**, de calculer automatiquement les notes selon un barème configurable, de visualiser un bilan statistique et d'exporter des relevés **Excel**, **CSV** et des **fiches individuelles PDF**.

---

## Modes de fonctionnement

Dès la fenêtre d'accueil, ÉvalTP propose deux modes adaptés à votre contexte :

- **Mode connecté au serveur (PocketBase)** :
  - Création et connexion à un compte enseignant.
  - Sauvegarde centralisée et synchronisation entre plusieurs appareils.
  - Partage sécurisé d'une évaluation avec des collègues invités disposant d'un compte (filtrage par groupe, masquage des notes existantes et expiration côté serveur).
  - Réception et fusion des évaluations soumises par les collègues évaluateurs.
  - URL du serveur configurable directement depuis l'écran de connexion (avec vérification en direct de l'état du serveur).
- **Mode local (hors connexion)** :
  - Utilisation immédiate sans compte ni serveur.
  - Sauvegarde automatique dans le navigateur (`localStorage`).
  - Export et import complet des sauvegardes au format `.json`.
  - Toutes les fonctionnalités de notation, bilan et exports (Excel, CSV, PDF) disponibles hors ligne.

---

## Fonctionnalités principales

### 1. Création et configuration des évaluations
- **Deux modes d'évaluation** :
  - **Individuel** : suivi et notation étudiant par étudiant.
  - **Sous-groupes** : évaluation collective par binôme, trinôme ou équipe, avec possibilité d'individualiser les notes, commentaires et bonus/malus.
- **Import de listes d'étudiants** : import direct de fichiers tableurs (`.xlsx`, `.xls`, `.csv`) avec téléchargement de fichiers modèles `.xlsx` prêts à l'emploi.
- **Barème et paramètres personnalisables** :
  - Gestion des compétences, intitulés et coefficients.
  - Configuration de la note maximale, de l'échelle de niveaux et des règles de calcul.
- **Protection contre les suppressions accidentelles** : modale de confirmation récapitulant l'évaluation avec case à cocher obligatoire avant suppression définitive.

### 2. Saisie en direct pendant le TP
- **Interface claire et rapide** adaptée au tactile (tablette/smartphone) comme au clavier.
- **Notation par niveaux de compétence** avec recalcul automatique et instantané de la note.
- **Bonus / Malus individuels et collectifs** : activables à la demande via un interrupteur **On/Off** afin de garder la fenêtre d'évaluation épurée par défaut, avec justification/commentaire associé.
- **Déclaration d'absence** : possibilité de déclarer un étudiant absent en précisant la date concernée. L'évaluation de l'étudiant est alors annulée (affichée `ABS` dans les listes, bilans et exports) et automatiquement exclue des moyennes et statistiques de groupe.
- **Remarques et appréciations** : saisie de commentaires individuels ou collectifs repris dans les exports et fiches PDF.

### 3. Partage collaboratif avec des collègues (mode serveur, compte requis)
- Invitation nominative de collègues disposant d'un compte enseignant (par adresse email), avec révocation individuelle à tout moment.
- Options de minimisation appliquées côté serveur : masquage des notes/remarques déjà saisies (activé par défaut), limitation à certains groupes de TP et expiration automatique.
- Les collègues invités retrouvent l'évaluation dans **Partagées avec moi** (ou via le lien direct `?eval=ID` après connexion), consultent les **Paramètres en lecture seule** (exports désactivés) et transmettent leurs notes.
- L'enseignant responsable vérifie, résout les conflits éventuels et fusionne les soumissions dans l'évaluation principale (avec proposition de suppression après fusion).

### 4. Bilan, statistiques et exports
- **Tableau de bilan** : vue synthétique de la promotion (moyenne, médiane, min/max, répartition et taux de réussite par compétence).
- **Export Excel (`.xlsx`)** : classeur multi-onglets complet généré avec SheetJS (protégé contre l'injection de formules).
- **Export CSV (`.csv`)** : tableau directement exploitable dans tout tableur ou ENT (protégé contre l'injection de formules).
- **Fiches individuelles PDF** : génération d'un document PDF prêt à imprimer ou distribuer (1 page par étudiant, version nominative ou pseudonymisée par numéro).
- **Sauvegarde / Restauration JSON** : archivage et transfert complet d'une ou plusieurs évaluations (fichier non chiffré à conserver sur un support sécurisé ; les partages sont désactivés à l'export et à la restauration).

---

## Démarrage rapide (développement)

### Prérequis
- [Node.js](https://nodejs.org/) (v18 ou supérieure)

### Installation et lancement
```bash
npm install
npm run dev
```

L'application est accessible en local sur `http://localhost:3000`.

### Compilation pour la production
```bash
npm run build
```

Les fichiers statiques prêts à déployer sont générés dans le dossier `dist/`.

---

## Auto-hébergement sur serveur personnel (PocketBase + Docker)

ÉvalTP peut être hébergé facilement sur votre propre serveur grâce au `docker-compose.yml` et au schéma PocketBase fournis :

1. **Compiler le frontend** et copier `dist/` dans `pb_public/` :
   ```bash
   npm install
   npm run build
   ```
2. **Lancer PocketBase avec Docker** :
   ```bash
   docker compose up -d
   ```
3. **Importer les collections** (`evaluations` et `submissions` ainsi que leurs règles API) dans l'interface d'administration PocketBase (`http://votre-serveur:8090/_/`) depuis *Settings → Import collections* avec le fichier `pocketbase/pb_schema.json`.

Pour plus de détails sur les collections, les règles API et la configuration de `VITE_POCKETBASE_URL`, consultez [`pocketbase/README.md`](pocketbase/README.md).

---

## Architecture du projet

```text
.
├── index.html                  # Structure HTML et vues/modales de l'application
├── docker-compose.yml          # Déploiement PocketBase + fichiers statiques (pb_public)
├── pocketbase/
│   ├── pb_schema.json          # Schéma PocketBase prêt à importer (evaluations, submissions)
│   └── README.md               # Guide détaillé de déploiement PocketBase
└── src/
    ├── main.js                 # Point d'entrée, routage des vues et orchestration
    ├── core/                   # État global, constantes et persistance locale
    ├── components/             # Vues et modales (connexion, tableau de bord, évaluation, bilan, partage, exports...)
    ├── models/                 # Structures de données des évaluations et étudiants
    ├── services/               # PocketBase, calcul de notes, statistiques, imports/exports (Excel, CSV, PDF, JSON)
    ├── styles/                 # Feuille de styles globale (Tailwind CSS v4)
    └── utils/                  # Fonctions utilitaires partagées
```

## Technologies utilisées
- **Frontend** : JavaScript modulaire (ES Modules), [Vite](https://vite.dev/), [Tailwind CSS v4](https://tailwindcss.com/)
- **Backend & Authentification (mode serveur)** : [PocketBase](https://pocketbase.io/)
- **Import / Export** : [SheetJS (`xlsx`)](https://sheetjs.com/) pour Excel/CSV, [jsPDF](https://github.com/parallax/jsPDF) pour les fiches PDF
