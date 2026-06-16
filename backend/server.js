require('dotenv').config();
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const { Resend } = require('resend');

const app = express();
const resend = new Resend(process.env.RESEND_API_KEY);

// Logos embarqués en Base64 pour les emails (pas de dépendance à une URL publique)
function loadLogoBase64(filename) {
  try {
    const data = fs.readFileSync(path.join(__dirname, '../images', filename));
    return 'data:image/png;base64,' + data.toString('base64');
  } catch { return ''; }
}
const LOGO_GIT = loadLogoBase64('Logo GIT.png');
const LOGO_EST = loadLogoBase64('Logo Satom.png');
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const PORT = process.env.PORT || 3000;

// ─── Base de données SQLite ───────────────────────────────────────────────────
const db = new Database(path.join(__dirname, 'conventions.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS conventions (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'etudiant_pending',
    -- Étudiant
    stu_nom TEXT,
    stu_prenom TEXT,
    stu_ddn TEXT,
    stu_email TEXT,
    stu_adresse TEXT,
    stu_tel TEXT,
    stu_formation TEXT,
    stu_signature TEXT,         -- base64 dataURL
    -- Entreprise
    ent_email_hint TEXT,        -- email saisi par l'étudiant
    ent_nom TEXT,
    ent_adresse TEXT,
    ent_resp TEXT,
    ent_fonction TEXT,
    ent_email TEXT,
    ent_tel TEXT,
    ent_signature TEXT,
    -- Stage
    stage_debut TEXT,
    stage_fin TEXT,
    stage_remun TEXT,
    stage_taux TEXT,
    stage_fonction TEXT,
    stage_essai TEXT,
    stage_vacances TEXT,
    stage_avantages TEXT,
    stage_missions TEXT,
    -- École
    ecole_signature TEXT,
    -- Tokens
    token_entreprise TEXT UNIQUE,
    token_ecole TEXT UNIQUE,
    -- Dates
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_token_ent  ON conventions(token_entreprise);
  CREATE INDEX IF NOT EXISTS idx_token_eco  ON conventions(token_ecole);
  CREATE INDEX IF NOT EXISTS idx_status     ON conventions(status);
`);

// Migration : ajouter les nouvelles colonnes si absentes
['stage_lieu', 'stage_temps_diplome'].forEach(col => {
  try { db.prepare(`ALTER TABLE conventions ADD COLUMN ${col} TEXT`).run(); } catch {}
});

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors({ origin: BASE_URL }));
app.use(express.json({ limit: '5mb' })); // 5mb pour les signatures base64
app.use(express.static(path.join(__dirname, '../frontend/public')));
app.use('/images', express.static(path.join(__dirname, '../images')));

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60 });
app.use('/api/', limiter);

// ─── Helpers ──────────────────────────────────────────────────────────────────
function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function generateId() {
  return crypto.randomBytes(8).toString('hex');
}

function touch(id) {
  db.prepare(`UPDATE conventions SET updated_at = datetime('now') WHERE id = ?`).run(id);
}

// ─── EMAIL TEMPLATES ─────────────────────────────────────────────────────────

function emailEntreprise({ stuNom, stuPrenom, formation, entEmail, token }) {
  const link = `${BASE_URL}/entreprise?token=${token}`;
  const logoGIT = LOGO_GIT;
  const logoEST = LOGO_EST;
  return {
    from: `${process.env.FROM_NAME} <${process.env.FROM_EMAIL}>`,
    to: entEmail,
    subject: `Convention de stage — ${stuNom} ${stuPrenom} — À compléter`,
    html: `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f7f6f2;font-family:Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:white;border-radius:12px;overflow:hidden;border:1px solid #d3d1c7">

  <tr><td style="background:white;padding:16px 32px;border-bottom:3px solid #185FA5">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><img src="${logoGIT}" alt="Geneva Institute of Technology" height="54" style="display:block;max-height:54px"></td>
      <td align="right"><img src="${logoEST}" alt="ESTIAM" height="54" style="display:block;max-height:54px"></td>
    </tr></table>
  </td></tr>

  <tr><td style="background:#185FA5;padding:22px 32px">
    <p style="color:white;font-size:20px;font-weight:bold;margin:0;font-family:Arial,sans-serif">Convention de stage — Action requise</p>
    <p style="color:rgba(255,255,255,0.82);font-size:13px;margin:5px 0 0;font-family:Arial,sans-serif">Geneva Institute of Technology × ESTIAM — Campus Genève</p>
  </td></tr>

  <tr><td style="padding:28px 32px;color:#2a2a28;font-size:15px;line-height:1.7;font-family:Arial,sans-serif">
    <p style="margin:0 0 14px">Bonjour,</p>
    <p style="margin:0 0 14px">L'étudiant·e ci-dessous vous désigne comme responsable de stage dans le cadre de sa formation au <strong>Geneva Institute of Technology / ESTIAM</strong>. Merci de compléter la partie entreprise de la convention.</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#e6f1fb;border-radius:8px;margin:18px 0"><tr><td style="padding:16px 20px">
      <table cellpadding="4" cellspacing="0">
        <tr><td style="font-weight:bold;color:#0c447c;font-size:14px;width:120px">Étudiant·e :</td><td style="color:#0c447c;font-size:14px">${stuPrenom} ${stuNom}</td></tr>
        <tr><td style="font-weight:bold;color:#0c447c;font-size:14px">Formation :</td><td style="color:#0c447c;font-size:14px">${formation}</td></tr>
      </table>
    </td></tr></table>
    <p style="margin:0 0 20px">Cliquez sur le bouton ci-dessous pour accéder au formulaire. <strong>Ce lien est personnel et sécurisé</strong> — il vous est destiné uniquement.</p>
    <table cellpadding="0" cellspacing="0"><tr><td style="background:#185FA5;border-radius:8px">
      <a href="${link}" style="display:inline-block;padding:15px 38px;color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;text-decoration:none;border-radius:8px;letter-spacing:0.01em">Compléter la convention de stage &rarr;</a>
    </td></tr></table>
    <p style="font-size:12px;color:#888;margin:18px 0 0">Lien valable 7 jours. Questions : <strong>+41 22 757 66 86</strong></p>
  </td></tr>

  <tr><td style="padding:14px 32px;background:#f1efe8;border-top:1px solid #d3d1c7;font-size:12px;color:#888780;font-family:Arial,sans-serif">
    Geneva Institute of Technology — Quai du Seujet 10, 1201 Genève | <a href="https://www.genevainstituteoftechnology.com" style="color:#185FA5;text-decoration:none">www.genevainstituteoftechnology.com</a>
  </td></tr>

</table>
</td></tr></table>
</body></html>`,
  };
}

function emailEcole({ stuNom, stuPrenom, entNom, token }) {
  const link = `${BASE_URL}/ecole?token=${token}`;
  const logoGIT = LOGO_GIT;
  const logoEST = LOGO_EST;
  return {
    from: `${process.env.FROM_NAME} <${process.env.FROM_EMAIL}>`,
    to: process.env.SCHOOL_ADMIN_EMAIL,
    subject: `Convention à valider — ${stuNom} ${stuPrenom} / ${entNom}`,
    html: `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f7f6f2;font-family:Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:white;border-radius:12px;overflow:hidden;border:1px solid #d3d1c7">

  <tr><td style="background:white;padding:16px 32px;border-bottom:3px solid #0F6E56">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><img src="${logoGIT}" alt="Geneva Institute of Technology" height="54" style="display:block;max-height:54px"></td>
      <td align="right"><img src="${logoEST}" alt="ESTIAM" height="54" style="display:block;max-height:54px"></td>
    </tr></table>
  </td></tr>

  <tr><td style="background:#0F6E56;padding:22px 32px">
    <p style="color:white;font-size:20px;font-weight:bold;margin:0;font-family:Arial,sans-serif">Convention complète — Signature de l'école requise</p>
    <p style="color:rgba(255,255,255,0.82);font-size:13px;margin:5px 0 0;font-family:Arial,sans-serif">Geneva Institute of Technology × ESTIAM — Campus Genève</p>
  </td></tr>

  <tr><td style="padding:28px 32px;color:#2a2a28;font-size:15px;line-height:1.7;font-family:Arial,sans-serif">
    <p style="margin:0 0 14px">Bonjour,</p>
    <p style="margin:0 0 14px">L'étudiant·e et l'entreprise ont complété et signé leur partie de la convention de stage. Il ne reste plus qu'à apposer la <strong>signature de l'école</strong> pour finaliser le document tripartite.</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#e1f5ee;border-radius:8px;margin:18px 0"><tr><td style="padding:16px 20px">
      <table cellpadding="4" cellspacing="0">
        <tr><td style="font-weight:bold;color:#085041;font-size:14px;width:120px">Étudiant·e :</td><td style="color:#085041;font-size:14px">${stuPrenom} ${stuNom}</td></tr>
        <tr><td style="font-weight:bold;color:#085041;font-size:14px">Entreprise :</td><td style="color:#085041;font-size:14px">${entNom}</td></tr>
      </table>
    </td></tr></table>
    <p style="margin:0 0 20px">Cliquez sur le bouton ci-dessous pour vérifier la convention et apposer la signature de l'école.</p>
    <table cellpadding="0" cellspacing="0"><tr><td style="background:#0F6E56;border-radius:8px">
      <a href="${link}" style="display:inline-block;padding:15px 38px;color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;text-decoration:none;border-radius:8px">Vérifier et signer (École) &rarr;</a>
    </td></tr></table>
  </td></tr>

  <tr><td style="padding:14px 32px;background:#f1efe8;border-top:1px solid #d3d1c7;font-size:12px;color:#888780;font-family:Arial,sans-serif">
    Geneva Institute of Technology — Quai du Seujet 10, 1201 Genève | <a href="https://www.genevainstituteoftechnology.com" style="color:#0F6E56;text-decoration:none">www.genevainstituteoftechnology.com</a>
  </td></tr>

</table>
</td></tr></table>
</body></html>`,
  };
}

function emailFinal({ to, name, pdfBase64, stuNom, stuPrenom, entNom }) {
  const logoGIT = LOGO_GIT;
  const logoEST = LOGO_EST;
  return {
    from: `${process.env.FROM_NAME} <${process.env.FROM_EMAIL}>`,
    to,
    subject: `Convention de stage signée — ${stuPrenom} ${stuNom} / ${entNom}`,
    html: `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f7f6f2;font-family:Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:white;border-radius:12px;overflow:hidden;border:1px solid #d3d1c7">

  <tr><td style="background:white;padding:16px 32px;border-bottom:3px solid #185FA5">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><img src="${logoGIT}" alt="Geneva Institute of Technology" height="54" style="display:block;max-height:54px"></td>
      <td align="right"><img src="${logoEST}" alt="ESTIAM" height="54" style="display:block;max-height:54px"></td>
    </tr></table>
  </td></tr>

  <tr><td style="background:#185FA5;padding:22px 32px">
    <p style="color:white;font-size:20px;font-weight:bold;margin:0;font-family:Arial,sans-serif">Convention de stage — Signée par les 3 parties</p>
    <p style="color:rgba(255,255,255,0.82);font-size:13px;margin:5px 0 0;font-family:Arial,sans-serif">Geneva Institute of Technology × ESTIAM — Campus Genève</p>
  </td></tr>

  <tr><td style="padding:28px 32px;color:#2a2a28;font-size:15px;line-height:1.7;font-family:Arial,sans-serif">
    <p style="margin:0 0 14px">Bonjour ${name},</p>
    <p style="margin:0 0 14px">La convention de stage entre <strong>${stuPrenom} ${stuNom}</strong> et <strong>${entNom}</strong> a été signée par les trois parties. Le document PDF officiel est joint à cet e-mail.</p>
    <table cellpadding="0" cellspacing="0" style="margin:18px 0"><tr>
      <td style="background:#e1f5ee;border-radius:6px;padding:10px 18px;color:#085041;font-size:15px;font-weight:bold;font-family:Arial,sans-serif">&#10003; Convention finalisée</td>
    </tr></table>
    <p style="font-size:13px;color:#666;margin:0">Conservez ce document PDF pour vos archives. En cas de question, contactez l'administration au <strong>+41 22 757 66 86</strong>.</p>
  </td></tr>

  <tr><td style="padding:14px 32px;background:#f1efe8;border-top:1px solid #d3d1c7;font-size:12px;color:#888780;font-family:Arial,sans-serif">
    Geneva Institute of Technology — Quai du Seujet 10, 1201 Genève | <a href="https://www.genevainstituteoftechnology.com" style="color:#185FA5;text-decoration:none">www.genevainstituteoftechnology.com</a>
  </td></tr>

</table>
</td></tr></table>
</body></html>`,
    attachments: [
      {
        filename: `convention_${stuNom}_${stuPrenom}.pdf`,
        content: Buffer.from(pdfBase64, 'base64'),
      },
    ],
  };
}

// ─── ROUTES API ───────────────────────────────────────────────────────────────

// POST /api/etudiant — Soumission partie étudiant
app.post('/api/etudiant', async (req, res) => {
  const {
    stuNom, stuPrenom, stuDdn, stuEmail, stuAdresse, stuTel,
    formation, entEmailHint, signature
  } = req.body;

  // Validation basique
  if (!stuNom || !stuPrenom || !stuEmail || !entEmailHint || !formation || !signature) {
    return res.status(400).json({ error: 'Champs obligatoires manquants.' });
  }

  const id = generateId();
  const tokenEntreprise = generateToken();

  try {
    db.prepare(`
      INSERT INTO conventions (
        id, status,
        stu_nom, stu_prenom, stu_ddn, stu_email, stu_adresse, stu_tel,
        stu_formation, stu_signature, ent_email_hint, token_entreprise
      ) VALUES (?, 'entreprise_pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, stuNom, stuPrenom, stuDdn, stuEmail, stuAdresse, stuTel,
           formation, signature, entEmailHint, tokenEntreprise);

    // Envoi email entreprise
    await resend.emails.send(emailEntreprise({
      stuNom, stuPrenom, formation,
      entEmail: entEmailHint,
      token: tokenEntreprise,
    }));

    res.json({ success: true, id, message: 'Email envoyé à l\'entreprise.' });
  } catch (err) {
    console.error('Erreur /api/etudiant:', err);
    res.status(500).json({ error: 'Erreur serveur. Veuillez réessayer.' });
  }
});

// GET /api/convention/entreprise/:token — Récupérer données pour l'entreprise
app.get('/api/convention/entreprise/:token', (req, res) => {
  const conv = db.prepare(`
    SELECT id, status, stu_nom, stu_prenom, stu_formation, stu_email
    FROM conventions WHERE token_entreprise = ?
  `).get(req.params.token);

  if (!conv) return res.status(404).json({ error: 'Lien invalide ou expiré.' });
  if (conv.status !== 'entreprise_pending') {
    return res.status(409).json({ error: 'Cette partie a déjà été complétée.' });
  }
  res.json(conv);
});

// POST /api/convention/entreprise/:token — Soumission partie entreprise
app.post('/api/convention/entreprise/:token', async (req, res) => {
  const conv = db.prepare(`
    SELECT id, status, stu_nom, stu_prenom, stu_email, stu_formation
    FROM conventions WHERE token_entreprise = ?
  `).get(req.params.token);

  if (!conv) return res.status(404).json({ error: 'Lien invalide.' });
  if (conv.status !== 'entreprise_pending') {
    return res.status(409).json({ error: 'Déjà complété.' });
  }

  const {
    entNom, entAdresse, entResp, entFonction, entEmail, entTel,
    stageDebut, stageFin, stageRemun, stageTaux, stageFonction,
    stageEssai, stageVacances, stageAvantages, stageMissions,
    stageLieu, stageTempsDiplome,
    signature
  } = req.body;

  if (!entNom || !entResp || !stageDebut || !stageFin || !stageMissions || !stageLieu || !signature) {
    return res.status(400).json({ error: 'Champs obligatoires manquants.' });
  }

  const tokenEcole = generateToken();

  try {
    db.prepare(`
      UPDATE conventions SET
        status = 'ecole_pending',
        ent_nom = ?, ent_adresse = ?, ent_resp = ?, ent_fonction = ?,
        ent_email = ?, ent_tel = ?, ent_signature = ?,
        stage_debut = ?, stage_fin = ?, stage_remun = ?, stage_taux = ?,
        stage_fonction = ?, stage_essai = ?, stage_vacances = ?,
        stage_avantages = ?, stage_missions = ?,
        stage_lieu = ?, stage_temps_diplome = ?,
        token_ecole = ?,
        updated_at = datetime('now')
      WHERE token_entreprise = ?
    `).run(
      entNom, entAdresse, entResp, entFonction, entEmail, entTel, signature,
      stageDebut, stageFin, stageRemun, stageTaux,
      stageFonction, stageEssai, stageVacances, stageAvantages, stageMissions,
      stageLieu, stageTempsDiplome || null,
      tokenEcole,
      req.params.token
    );

    // Envoi email école
    await resend.emails.send(emailEcole({
      stuNom: conv.stu_nom, stuPrenom: conv.stu_prenom,
      entNom,
      token: tokenEcole,
    }));

    res.json({ success: true, message: 'Email envoyé à l\'école.' });
  } catch (err) {
    console.error('Erreur /api/convention/entreprise:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// GET /api/convention/ecole/:token — Récupérer données complètes pour l'école
app.get('/api/convention/ecole/:token', (req, res) => {
  const conv = db.prepare(`
    SELECT id, status,
      stu_nom, stu_prenom, stu_ddn, stu_email, stu_adresse, stu_tel, stu_formation, stu_signature,
      ent_nom, ent_adresse, ent_resp, ent_fonction, ent_email, ent_tel, ent_signature,
      stage_debut, stage_fin, stage_remun, stage_taux, stage_fonction,
      stage_essai, stage_vacances, stage_avantages, stage_missions,
      stage_lieu, stage_temps_diplome
    FROM conventions WHERE token_ecole = ?
  `).get(req.params.token);

  if (!conv) return res.status(404).json({ error: 'Lien invalide ou expiré.' });
  if (conv.status !== 'ecole_pending') {
    return res.status(409).json({ error: 'Cette convention a déjà été finalisée.' });
  }
  res.json(conv);
});

// POST /api/convention/ecole/:token — Signature finale + envoi PDF
app.post('/api/convention/ecole/:token', async (req, res) => {
  const conv = db.prepare(`SELECT * FROM conventions WHERE token_ecole = ?`).get(req.params.token);

  if (!conv) return res.status(404).json({ error: 'Lien invalide.' });
  if (conv.status !== 'ecole_pending') return res.status(409).json({ error: 'Déjà finalisée.' });

  const { signature, pdfBase64 } = req.body;
  if (!signature || !pdfBase64) {
    return res.status(400).json({ error: 'Signature et PDF requis.' });
  }

  try {
    db.prepare(`
      UPDATE conventions SET
        status = 'completed',
        ecole_signature = ?,
        updated_at = datetime('now')
      WHERE token_ecole = ?
    `).run(signature, req.params.token);

    // Extraire le contenu base64 brut (supporte tout format de data URI)
    const commaIdx = pdfBase64.indexOf(',');
    const pdfData = commaIdx >= 0 ? pdfBase64.slice(commaIdx + 1) : pdfBase64;

    // Envoi aux 3 parties
    const parties = [
      { to: conv.stu_email,   name: `${conv.stu_prenom} ${conv.stu_nom}` },
      { to: conv.ent_email,   name: conv.ent_resp },
      { to: process.env.SCHOOL_ADMIN_EMAIL, name: 'Administration GIT/ESTIAM' },
    ];

    await Promise.all(parties.map(p =>
      resend.emails.send(emailFinal({
        to: p.to,
        name: p.name,
        pdfBase64: pdfData,
        stuNom: conv.stu_nom,
        stuPrenom: conv.stu_prenom,
        entNom: conv.ent_nom,
      }))
    ));

    res.json({ success: true, message: 'Convention finalisée. Emails envoyés aux 3 parties.' });
  } catch (err) {
    console.error('Erreur /api/convention/ecole:', err);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// ─── SPA fallback ─────────────────────────────────────────────────────────────
// Routes frontend : /, /entreprise, /ecole — toutes servent index.html
app.get(/^\/(?!api).*/, (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/public/index.html'));
});

// ─── Démarrage ────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✓ Serveur démarré sur http://localhost:${PORT}`);
  console.log(`  Base URL : ${BASE_URL}`);
});
