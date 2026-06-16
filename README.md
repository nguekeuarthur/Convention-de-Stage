# Convention de Stage — GIT × ESTIAM
## Plateforme tripartite avec e-mails tokenisés, base de données et PDF

---

## Architecture

```
convention-stage/
├── backend/
│   ├── server.js          ← API REST Node.js/Express
│   ├── package.json
│   ├── .env.example       ← Copier en .env et remplir
│   └── conventions.db     ← Créé automatiquement au démarrage
└── frontend/
    └── public/
        └── index.html     ← SPA (servi par le backend)
```

---

## Ce que fait chaque partie

| Élément | Rôle |
|---|---|
| `server.js` | API REST, gestion des tokens, envoi des e-mails, orchestration du flux |
| `better-sqlite3` | Base de données locale — toutes les conventions, signatures, états |
| `Resend` | Service d'envoi d'e-mails transactionnels (gratuit jusqu'à 3000/mois) |
| `jsPDF` (client) | Génération du PDF signé directement dans le navigateur avant upload |
| Tokens 64-char | Authentification sans compte — chaque destinataire a un lien unique |

---

## Installation et démarrage

### 1. Prérequis
- Node.js 18+ (`node --version`)
- Un compte Resend (gratuit) : https://resend.com
- Un domaine vérifié dans Resend pour l'e-mail expéditeur

### 2. Installer les dépendances
```bash
cd backend
npm install
```

### 3. Configurer l'environnement
```bash
cp .env.example .env
```
Éditer `.env` et remplir :
- `RESEND_API_KEY` — votre clé API Resend
- `BASE_URL` — URL publique de votre serveur (ex: `https://convention.git.swiss`)
- `FROM_EMAIL` — e-mail expéditeur vérifié dans Resend
- `SCHOOL_ADMIN_EMAIL` — e-mail de l'administration de l'école
- `TOKEN_SECRET` — chaîne aléatoire longue (ex: `openssl rand -hex 32`)

### 4. Démarrer
```bash
# Développement (avec rechargement automatique)
npm run dev

# Production
npm start
```

Le serveur démarre sur http://localhost:3000

---

## Déploiement en production

### Option A — VPS (Hetzner, DigitalOcean, etc.)
```bash
# Sur le serveur
git clone <repo> convention-stage
cd convention-stage/backend
npm install --production
cp .env.example .env
# Éditer .env avec les vraies valeurs

# Avec PM2 pour garder en vie
npm install -g pm2
pm2 start server.js --name convention-stage
pm2 startup
pm2 save
```

Configurer Nginx comme reverse proxy :
```nginx
server {
    listen 80;
    server_name convention.git.swiss;
    
    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```
Puis : `certbot --nginx -d convention.git.swiss`

### Option B — Railway (plus simple, ~5$/mois)
1. Créer un projet sur https://railway.app
2. Connecter le repo GitHub
3. Définir les variables d'environnement dans Railway
4. Railway détecte `package.json` et démarre automatiquement

### Option C — Render (gratuit avec limitations)
1. New Web Service sur https://render.com
2. Root Directory : `backend`
3. Build Command : `npm install`
4. Start Command : `node server.js`
5. Ajouter les variables d'environnement

> ⚠️ Sur Render gratuit, SQLite se remet à zéro à chaque redémarrage.
> Migrer vers PostgreSQL (voir ci-dessous) pour la production.

---

## Migration vers PostgreSQL (recommandé en production)

Remplacer `better-sqlite3` par `pg` :

```bash
npm install pg
npm uninstall better-sqlite3
```

Modifier les requêtes dans `server.js` :
```js
// Remplacer
const db = new Database('conventions.db');
db.prepare('SELECT ...').get(params);

// Par
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
await pool.query('SELECT ...', [params]);
```

Railway et Render proposent tous deux PostgreSQL managé.

---

## Flux de données complet

```
[Étudiant] POST /api/etudiant
    ↓ Création convention en DB (status: entreprise_pending)
    ↓ Génération token_entreprise (64 hex chars)
    ↓ Email → responsable entreprise avec lien /?token=TOKEN

[Entreprise] GET /api/convention/entreprise/:token
    ↓ Vérification token + status
    ↓ Retour données étudiant (lecture seule)

[Entreprise] POST /api/convention/entreprise/:token
    ↓ Mise à jour DB (status: ecole_pending)
    ↓ Génération token_ecole
    ↓ Email → administration école

[École] GET /api/convention/ecole/:token
    ↓ Retour données complètes (étudiant + entreprise)

[École] POST /api/convention/ecole/:token
    ↓ Reçoit signature + PDF base64 (généré côté client)
    ↓ Mise à jour DB (status: completed)
    ↓ Email avec PDF joint → étudiant + entreprise + école
```

---

## Sécurité

- Tokens de 32 bytes aléatoires = 64 caractères hex → impossible à deviner
- Chaque token n'est utilisable qu'une seule fois (vérification du `status`)
- Rate limiting : 60 requêtes / 15 minutes par IP
- Les données sensibles (signatures base64) ne sont jamais exposées dans les GETs de l'API étudiant
- CORS limité à `BASE_URL`

---

## Variables d'environnement complètes

| Variable | Description | Exemple |
|---|---|---|
| `BASE_URL` | URL publique du site | `https://convention.git.swiss` |
| `RESEND_API_KEY` | Clé API Resend | `re_xxxx...` |
| `FROM_EMAIL` | E-mail expéditeur (vérifié) | `noreply@git.swiss` |
| `FROM_NAME` | Nom affiché | `GIT / ESTIAM` |
| `SCHOOL_ADMIN_EMAIL` | E-mail administration école | `admin@git.swiss` |
| `PORT` | Port du serveur | `3000` |
| `TOKEN_SECRET` | Secret pour tokens | `openssl rand -hex 32` |
