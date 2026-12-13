/**
 * Album de famille — Google Apps Script
 * Le dossier Drive reste PRIVÉ : la page lit les photos et vidéos avec votre compte,
 * et ne les montre qu'aux personnes qui connaissent le code familial.
 *
 * Réglages (Paramètres du projet > Propriétés du script) :
 *   FOLDER_ID   = identifiant du dossier Drive principal (la fin de son adresse)
 *   CODE        = code familial (chiffres et/ou lettres, 6 caractères ou plus conseillé)
 *   ALBUM_TITLE = (facultatif) titre affiché, ex. "Photos de la famille"
 *   VISION_KEY  = (facultatif) clé de l'API Google Cloud Vision, pour trier les photos par type
 *   VISION_MAX_MOIS = (facultatif) nombre maximum de photos analysées par mois (900 par défaut = gratuit)
 *
 * Organisation du dossier : chaque sous-dossier = un album.
 * Les photos et vidéos posées directement dans le dossier principal forment l'album "Divers".
 *
 * Une seule interface : l'appli installable, hébergée sur GitHub Pages
 * (https://mthorlak.github.io/album-famille/). Elle appelle ce script via doPost.
 * Ouvrir le lien /exec dans un navigateur renvoie simplement vers l'appli (doGet).
 *   ADRESSE_APPLI = (facultatif) autre adresse de l'appli, si elle change un jour
 *
 * Ce fichier est déployé automatiquement depuis le dépôt GitHub (dossier apps-script) :
 * ne pas le modifier dans l'éditeur Apps Script, la prochaine fusion écraserait le changement.
 * Il ne contient aucun secret : code, clé et dossier sont dans les propriétés du script.
 */

const MAX_ESSAIS = 20;                    // essais de code ratés tolérés…
const BLOCAGE_SECONDES = 900;             // …par tranche de 15 minutes
const MORCEAU_VIDEO = 3 * 1024 * 1024;    // les vidéos sont envoyées par morceaux de 3 Mo
const VIDEO_MAX = 300 * 1024 * 1024;      // au-delà de 300 Mo, la vidéo n'est pas proposée

const ADRESSE_APPLI = 'https://mthorlak.github.io/album-famille/';

/** Le lien /exec ouvert dans un navigateur : renvoie vers l'appli (seule interface). */
function doGet() {
  const t = HtmlService.createTemplateFromFile('Redirection');
  t.adresse = prop_('ADRESSE_APPLI') || ADRESSE_APPLI;
  return t.evaluate()
    .setTitle('Album de famille')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Point d'entrée de l'appli installable : { fn, code, args } → { ok, r } ou { ok:false, e }. */
function doPost(e) {
  let rep;
  try {
    const q = JSON.parse(e.postData.contents);
    const fonctions = { titre: titre, listerAlbums: listerAlbums, listerPhotos: listerPhotos, listerParType: listerParType,
                        image: image, videoInfo: videoInfo, videoMorceau: videoMorceau };
    if (!Object.prototype.hasOwnProperty.call(fonctions, q.fn)) throw new Error('INCONNU');
    rep = { ok: true, r: fonctions[q.fn].apply(null, [q.code].concat(q.args || [])) };
  } catch (err) {
    rep = { ok: false, e: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(rep)).setMimeType(ContentService.MimeType.JSON);
}

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }

function verifierCode_(code) {
  const cache = CacheService.getScriptCache();
  const echecs = Number(cache.get('echecs') || 0);
  if (echecs >= MAX_ESSAIS) throw new Error('TROP_ESSAIS');
  const attendu = String(prop_('CODE') || '');
  if (!attendu || String(code || '').trim() !== attendu) {
    cache.put('echecs', String(echecs + 1), BLOCAGE_SECONDES);
    throw new Error('CODE_FAUX');
  }
}

/** Vérifie qu'un fichier est bien dans le dossier familial (ou un de ses albums) et le renvoie. */
function verifierFichier_(fileId) {
  const cache = CacheService.getScriptCache();
  const f = DriveApp.getFileById(fileId);
  if (cache.get('ok_' + fileId)) return f;
  const racineId = prop_('FOLDER_ID');
  const parents = f.getParents();
  let ok = false;
  while (parents.hasNext() && !ok) {
    const p = parents.next();
    if (p.getId() === racineId) { ok = true; break; }
    const gp = p.getParents();
    while (gp.hasNext()) if (gp.next().getId() === racineId) ok = true;
  }
  if (!ok) throw new Error('INTERDIT');
  cache.put('ok_' + fileId, '1', 21600);
  return f;
}

function typeMedia_(f) {
  const m = f.getMimeType();
  if (/^image\//.test(m)) return 'photo';
  if (/^video\//.test(m)) return 'video';
  return null;
}

function mediasDe_(dossier) {
  const out = [];
  const it = dossier.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const type = typeMedia_(f);
    if (type) out.push({ id: f.getId(), nom: f.getName(), date: f.getDateCreated().getTime(), video: type === 'video' });
  }
  out.sort((a, b) => b.date - a.date); // plus récentes d'abord
  return out;
}

function resumeAlbum_(d, nom, tags) {
  const medias = mediasDe_(d);
  if (!medias.length) return null;
  const nbVideos = medias.filter(m => m.video).length;
  const couv = medias.find(m => !m.video) || medias[0];
  let types = 0;
  medias.forEach(m => { types |= m.video ? VIDEO_BIT : (tags[m.id] || 0); });
  return { id: d.getId(), nom: nom, nb: medias.length - nbVideos, nbVideos: nbVideos, couverture: couv.id, types: types };
}

/** Ordre alphabétique « naturel » en français : accents ignorés, « Album 2 » avant « Album 10 ». */
function comparerNoms_(a, b) {
  try { return a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' }); }
  catch (e) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; }
}

/** Titre de l'album (pour l'appli installable). */
function titre(code) {
  verifierCode_(code);
  return prop_('ALBUM_TITLE') || 'Album de famille';
}

/** Liste des albums (sous-dossiers) avec une image de couverture. */
function listerAlbums(code) {
  verifierCode_(code);
  const racine = DriveApp.getFolderById(prop_('FOLDER_ID'));
  const tags = lireTags_();
  const albums = [];
  const it = racine.getFolders();
  while (it.hasNext()) {
    const d = it.next();
    const a = resumeAlbum_(d, d.getName(), tags);
    if (a) albums.push(a);
  }
  albums.sort((a, b) => comparerNoms_(a.nom, b.nom));
  const divers = resumeAlbum_(racine, 'Divers', tags);
  if (divers) albums.push(divers);
  return albums;
}

/** Photos et vidéos d'un album. Vérifie que l'album est bien dans le dossier familial. */
function listerPhotos(code, albumId) {
  verifierCode_(code);
  const racineId = prop_('FOLDER_ID');
  const d = DriveApp.getFolderById(albumId);
  if (albumId !== racineId) {
    const parents = d.getParents();
    let ok = false;
    while (parents.hasNext()) if (parents.next().getId() === racineId) ok = true;
    if (!ok) throw new Error('INTERDIT');
  }
  const tags = lireTags_();
  return mediasDe_(d).map(p => ({ id: p.id, nom: p.nom, video: p.video, t: p.video ? VIDEO_BIT : (tags[p.id] || 0) }));
}

/** Toutes les photos d'un type (ex. "animaux"), tous albums confondus, les plus récentes d'abord. */
function listerParType(code, cle) {
  verifierCode_(code);
  const cat = CATEGORIES.filter(c => c.cle === cle)[0];
  const bit = cle === 'videos' ? VIDEO_BIT : cat ? cat.bit : 0;
  if (!bit) throw new Error('INCONNU');
  const tags = lireTags_();
  const tout = [];
  dossiersAlbum_().forEach(d => mediasDe_(d).forEach(m => {
    const t = m.video ? VIDEO_BIT : (tags[m.id] || 0);
    if (t & bit) tout.push({ id: m.id, nom: m.nom, video: m.video, t: t, date: m.date });
  }));
  tout.sort((a, b) => b.date - a.date);
  return tout.map(p => ({ id: p.id, nom: p.nom, video: p.video, t: p.t }));
}

/** Le dossier principal et ses sous-dossiers (les albums). */
function dossiersAlbum_() {
  const racine = DriveApp.getFolderById(prop_('FOLDER_ID'));
  const out = [racine];
  const it = racine.getFolders();
  while (it.hasNext()) out.push(it.next());
  return out;
}

/** Renvoie une image (ou l'aperçu d'une vidéo) redimensionnée, sous forme de data URL. */
function image(code, fileId, taille) {
  verifierCode_(code);
  const f = verifierFichier_(fileId);

  const s = Math.min(Math.max(Number(taille) || 400, 100), 2000);
  const cle = 'img_' + fileId + '_' + s;
  const cache = CacheService.getScriptCache();
  const enCache = cache.get(cle);
  if (enCache) return enCache;

  let blob = vignette_(fileId, s);
  if (!blob) {
    // Une vidéo tout juste déposée n'a pas encore d'aperçu : on ne télécharge pas la vidéo entière pour ça.
    if (/^video\//.test(f.getMimeType())) throw new Error('PAS_DE_VIGNETTE');
    blob = f.getBlob(); // repli : image originale (plus lente)
  }
  const dataUrl = 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes());
  if (dataUrl.length < 100000) cache.put(cle, dataUrl, 21600); // 6 h, petites images seulement
  return dataUrl;
}

/** Aperçu réduit d'un fichier Drive (s pixels), ou null s'il n'existe pas encore. */
function vignette_(fileId, s) {
  const jeton = ScriptApp.getOAuthToken();
  const meta = JSON.parse(UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?fields=thumbnailLink',
    { headers: { Authorization: 'Bearer ' + jeton } }).getContentText());
  if (!meta.thumbnailLink) return null;
  const url = meta.thumbnailLink.replace(/=s\d+(-[a-z0-9-]+)?$/i, '') + '=s' + s;
  try { return UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + jeton } }).getBlob(); } catch (e) { return null; }
}

/** Taille et type d'une vidéo, avant de la charger morceau par morceau. */
function videoInfo(code, fileId) {
  verifierCode_(code);
  const f = verifierFichier_(fileId);
  const type = f.getMimeType();
  if (!/^video\//.test(type)) throw new Error('INTERDIT');
  const taille = f.getSize();
  if (taille > VIDEO_MAX) throw new Error('TROP_GROS');
  return { taille: taille, type: type, morceau: MORCEAU_VIDEO };
}

/** Un morceau de vidéo (3 Mo à partir de "debut"), encodé en base64. Le dossier Drive reste privé. */
function videoMorceau(code, fileId, debut) {
  verifierCode_(code);
  const f = verifierFichier_(fileId);
  if (!/^video\//.test(f.getMimeType())) throw new Error('INTERDIT');
  const d = Math.max(0, Math.floor(Number(debut) || 0));
  const fin = d + MORCEAU_VIDEO - 1;
  const rep = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media',
    { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: 'bytes=' + d + '-' + fin } });
  return Utilities.base64Encode(rep.getContent());
}

/** À lancer une fois depuis l'éditeur pour autoriser l'accès à Drive et tester les réglages. */
function test() {
  const albums = listerAlbums(prop_('CODE'));
  Logger.log('%s album(s) trouvé(s) : %s', albums.length,
    albums.map(a => a.nom + ' (' + a.nb + ' photos, ' + a.nbVideos + ' vidéos)').join(', '));
}

/* ===================== Tri des photos par type =====================
 * Les photos sont regardées une seule fois par Google Cloud Vision (une petite version de 640 px),
 * qui renvoie des mots-clés (« Dog », « Beach », « Birthday cake »…) et le nombre de visages.
 * On les range dans quelques catégories simples. Seul le résultat (un petit nombre par photo)
 * est gardé, dans les propriétés du script : rien n'est écrit dans votre Drive.
 * Une fois par heure, le script analyse les nouvelles photos (déclencheur créé par activerTri).
 */
const VIDEO_BIT = 128;
const CATEGORIES = [
  { cle: 'personnes', bit: 1, mots: ['person', 'people', 'smile', 'selfie', 'portrait', 'facial expression', 'family', 'crowd', 'grandparent'] },
  { cle: 'enfants',   bit: 2, mots: ['child', 'baby', 'toddler', 'infant', 'kid', 'boy', 'girl', 'baby & toddler clothing', 'child model'] },
  { cle: 'animaux',   bit: 4, mots: ['animal', 'pet', 'dog', 'cat', 'bird', 'horse', 'cattle', 'cow', 'sheep', 'goat', 'chicken', 'duck',
      'fish', 'rabbit', 'pig', 'insect', 'butterfly', 'mammal', 'livestock', 'wildlife', 'dog breed', 'companion dog', 'felidae',
      'canidae', 'carnivore', 'small to medium-sized cats', 'whiskers', 'snout', 'fur', 'puppy', 'kitten', 'pony', 'donkey'] },
  { cle: 'nature',    bit: 8, mots: ['landscape', 'natural landscape', 'mountain', 'mountainous landforms', 'sky', 'beach', 'sea', 'ocean',
      'coast', 'shore', 'lake', 'river', 'forest', 'nature', 'cloud', 'sunset', 'sunrise', 'snow', 'field', 'hill', 'tree', 'flower',
      'garden', 'grass', 'meadow', 'highland', 'horizon', 'body of water', 'wilderness', 'valley', 'water', 'park', 'countryside'] },
  { cle: 'fetes',     bit: 16, mots: ['party', 'birthday', 'birthday cake', 'cake', 'candle', 'celebration', 'christmas', 'christmas tree',
      'christmas decoration', 'christmas eve', 'christmas ornament', 'balloon', 'wedding', 'party supply', 'gift', 'holiday',
      'confetti', 'costume', 'carnival', 'festival', 'new year', 'easter', 'ceremony', 'bride', 'event', 'santa claus'] },
  { cle: 'repas',     bit: 32, mots: ['food', 'tableware', 'dish', 'cuisine', 'meal', 'recipe', 'drink', 'dessert', 'baked goods',
      'ingredient', 'dinner', 'lunch', 'breakfast', 'wine', 'fruit', 'produce', 'kitchen utensil', 'cooking'] }
];
const SCORE_MIN = 0.65;   // confiance minimale d'un mot-clé
const PAR_PAQUET = 16;    // photos envoyées ensemble à Vision
const NB_MAX_PAR_TOUR = 200;

/** Les types trouvés : { idFichier: nombre }. Rangés par morceaux dans les propriétés (TAGS_0, TAGS_1…). */
function lireTags_() {
  const tout = PropertiesService.getScriptProperties().getProperties();
  const tags = {};
  Object.keys(tout).filter(k => /^TAGS_\d+$/.test(k)).forEach(k =>
    tout[k].split(',').forEach(x => { const i = x.indexOf(':'); if (i > 0) tags[x.slice(0, i)] = Number(x.slice(i + 1)) || 0; }));
  return tags;
}
function ecrireTags_(tags) {
  const props = PropertiesService.getScriptProperties();
  const morceaux = [];
  let cur = [], long = 0;
  Object.keys(tags).forEach(id => {
    const e = id + ':' + tags[id];
    if (long + e.length + 1 > 8500) { morceaux.push(cur.join(',')); cur = []; long = 0; }
    cur.push(e); long += e.length + 1;
  });
  if (cur.length) morceaux.push(cur.join(','));
  const nouv = {};
  morceaux.forEach((m, i) => nouv['TAGS_' + i] = m);
  props.setProperties(nouv, false);
  Object.keys(props.getProperties()).forEach(k => { if (/^TAGS_\d+$/.test(k) && !(k in nouv)) props.deleteProperty(k); });
}

/** Transforme la réponse de Vision en un nombre (une case par catégorie). */
function typesDepuisVision_(rep) {
  const mots = (rep.labelAnnotations || []).filter(l => l.score >= SCORE_MIN).map(l => String(l.description).toLowerCase());
  const visages = (rep.faceAnnotations || []).filter(f => (f.detectionConfidence || 0) >= 0.6).length;
  let t = 0;
  CATEGORIES.forEach(c => { if (mots.some(m => c.mots.indexOf(m) >= 0)) t |= c.bit; });
  if (visages) t |= 1;
  if (t & 2) t |= 1; // un enfant est aussi une personne
  return t | 64;      // 64 = « déjà analysée », pour ne pas la renvoyer à Vision
}

function moisCourant_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM'); }

/** Analyse les photos pas encore triées (lancé chaque heure par le déclencheur). */
function analyserPhotos() {
  const cle = prop_('VISION_KEY');
  if (!cle) { Logger.log('Pas de VISION_KEY : tri par type désactivé.'); return; }
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(1000)) return;
  try {
    const debut = Date.now();
    const props = PropertiesService.getScriptProperties();
    const max = Number(prop_('VISION_MAX_MOIS') || 900);
    let [mois, faits] = String(prop_('VISION_COMPTEUR') || '').split('=');
    faits = mois === moisCourant_() ? Number(faits) || 0 : 0;

    const tags = lireTags_();
    const presents = {}, aFaire = [];
    dossiersAlbum_().forEach(d => mediasDe_(d).forEach(m => {
      if (m.video) return;
      presents[m.id] = true;
      if (!tags[m.id]) aFaire.push(m.id);
    }));
    // On oublie les photos retirées du Drive.
    let change = false;
    Object.keys(tags).forEach(id => { if (!presents[id]) { delete tags[id]; change = true; } });

    const reste = Math.min(aFaire.length, NB_MAX_PAR_TOUR, Math.max(0, max - faits));
    const jeton = ScriptApp.getOAuthToken();
    for (let i = 0; i < reste && Date.now() - debut < 4 * 60 * 1000; i += PAR_PAQUET) {
      const ids = aFaire.slice(i, Math.min(i + PAR_PAQUET, reste));
      const metas = UrlFetchApp.fetchAll(ids.map(id => ({
        url: 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?fields=thumbnailLink',
        headers: { Authorization: 'Bearer ' + jeton }, muteHttpExceptions: true })));
      const avecVignette = [], liens = [];
      metas.forEach((r, j) => {
        const lien = r.getResponseCode() === 200 && JSON.parse(r.getContentText()).thumbnailLink;
        if (lien) { avecVignette.push(ids[j]); liens.push(lien.replace(/=s\d+(-[a-z0-9-]+)?$/i, '') + '=s640'); }
      });
      if (!avecVignette.length) continue; // aperçus pas encore prêts : on réessaiera plus tard
      const images = UrlFetchApp.fetchAll(liens.map(u => ({ url: u, headers: { Authorization: 'Bearer ' + jeton }, muteHttpExceptions: true })));
      const requetes = [], idsEnvoyes = [];
      images.forEach((r, j) => {
        if (r.getResponseCode() !== 200) return;
        idsEnvoyes.push(avecVignette[j]);
        requetes.push({ image: { content: Utilities.base64Encode(r.getContent()) },
          features: [{ type: 'LABEL_DETECTION', maxResults: 20 }, { type: 'FACE_DETECTION', maxResults: 5 }] });
      });
      if (!requetes.length) continue;
      const rep = UrlFetchApp.fetch('https://vision.googleapis.com/v1/images:annotate?key=' + encodeURIComponent(cle), {
        method: 'post', contentType: 'application/json', payload: JSON.stringify({ requests: requetes }), muteHttpExceptions: true });
      if (rep.getResponseCode() !== 200) {
        Logger.log('Vision a refusé (%s) : %s', rep.getResponseCode(), rep.getContentText().slice(0, 500));
        break;
      }
      JSON.parse(rep.getContentText()).responses.forEach((r, j) => {
        if (r.error) return;
        tags[idsEnvoyes[j]] = typesDepuisVision_(r);
      });
      faits += idsEnvoyes.length;
      change = true;
    }
    if (change) ecrireTags_(tags);
    props.setProperty('VISION_COMPTEUR', moisCourant_() + '=' + faits);
    Logger.log('%s photo(s) analysée(s) ce mois-ci (maximum %s). Encore %s à analyser.',
      faits, max, Object.keys(presents).filter(id => !tags[id]).length);
  } finally {
    verrou.releaseLock();
  }
}

/** À lancer une fois depuis l'éditeur : analyse un premier lot et programme la suite chaque heure. */
function activerTri() {
  if (!prop_('VISION_KEY')) throw new Error('Ajoutez d\'abord la propriété VISION_KEY (voir le guide).');
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'analyserPhotos') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('analyserPhotos').timeBased().everyHours(1).create();
  analyserPhotos();
}

/** Pour arrêter l'analyse automatique (les types déjà trouvés restent). */
function desactiverTri() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'analyserPhotos') ScriptApp.deleteTrigger(t); });
  Logger.log('Analyse automatique arrêtée.');
}

/** Pour tout recommencer (ex. après avoir changé les catégories) : efface les types trouvés. */
function effacerTri() {
  ecrireTags_({});
  Logger.log('Types effacés. Ils seront recalculés au prochain passage.');
}
