import { Effect } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { Public } from './http/middleware';
import { Html } from './http/schemas';

/**
 * The privacy page, served by the API itself. The App Store asks for a URL
 * before it will take a build, and a page that lives with the code cannot
 * drift from what the code does.
 */
const PAGE = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Gloups, confidentialité</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0 auto; padding: 40px 22px 80px; max-width: 40rem;
         font: 17px/1.6 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
         color: #2E1F16; background: #FBF4EA; }
  h1 { font-size: 30px; line-height: 1.2; margin: 0 0 6px; }
  h2 { font-size: 19px; margin: 34px 0 8px; }
  p, li { color: #4A3A2C; }
  .date { color: #7F6C5A; font-size: 15px; margin: 0 0 10px; }
  a { color: #B0561F; }
  @media (prefers-color-scheme: dark) {
    body { background: #17110D; color: #F6EDE1; }
    p, li { color: #D8C8B6; }
    .date { color: #A08B76; }
  }
</style>
</head>
<body>
<h1>Gloups, et tes données</h1>
<p class="date">Dernière mise à jour: 6 novembre 2026</p>

<p>Gloups est une application de suivi alimentaire éditée par un particulier. Elle
n'a ni compte, ni email, ni mot de passe: ton téléphone est identifié par un
numéro tiré au hasard à la première ouverture.</p>

<h2>Ce qui est enregistré</h2>
<ul>
  <li>Ton profil: sexe, taille, poids, année de naissance, niveau d'activité,
  objectif. Ils servent à calculer ton objectif de calories, rien d'autre.</li>
  <li>Tes repas: le texte ou la photo, les aliments reconnus, leurs quantités et
  leurs valeurs nutritionnelles.</li>
  <li>Les données de santé que tu autorises: calories dépensées, pas, poids,
  lues dans Apple Santé pour ajuster ton objectif du jour. Gloups y écrit aussi
  les calories de tes repas si tu l'acceptes.</li>
  <li>Tes conversations avec le coach, que tu peux effacer à tout moment depuis
  l'écran du coach.</li>
</ul>

<h2>Où c'est enregistré</h2>
<p>Sur un serveur privé en France, tenu par l'éditeur de l'application. Rien
n'est vendu, loué, ni transmis à des annonceurs. Aucune donnée de santé n'est
utilisée à des fins publicitaires, jamais.</p>

<h2>Qui d'autre y touche</h2>
<ul>
  <li><strong>OpenCode</strong> et <strong>DeepSeek</strong>, pour l'estimation et
  le coach: la photo ou la phrase de ton repas, ou ta question au coach, passe par
  le service OpenCode Go jusqu'au modèle DeepSeek V4.1 Flash, qui nomme les
  aliments et leurs quantités. Elle n'est pas utilisée pour entraîner le modèle.
  Ce choix peut évoluer: si le prestataire change, cette page change avec lui.</li>
  <li><strong>ANSES/CIQUAL</strong> et <strong>Open Food Facts</strong>, d'où
  viennent les valeurs nutritionnelles. Ce sont des bases publiques consultées
  côté serveur: rien de personnel ne leur est envoyé.</li>
  <li><strong>Cloudflare</strong>, qui achemine les échanges entre l'application
  et le serveur, et garde une copie chiffrée des sauvegardes. Cette copie est
  illisible sans une clé que seul l'éditeur détient.</li>
  <li><strong>Apple</strong>, si tu prends un abonnement: le paiement passe par
  l'App Store, l'application ne voit jamais ton moyen de paiement.</li>
</ul>

<h2>Savoir si l'application marche</h2>
<p>L'application envoie des événements anonymes pour repérer ce qui est lent ou
cassé: quel écran est ouvert, combien de temps une opération a pris, quel type
d'erreur est survenu, sur iOS ou Android, et dans quelle version. Ils ne portent
ni ton identifiant, ni ton adresse, ni tes repas, ni aucune donnée de santé: rien
ne les relie à toi. Ils restent sur le même serveur, et sont effacés au bout de 90
jours.</p>
<p>Si l'application plante, elle envoie un rapport: le type d'erreur et l'endroit
du code où elle a eu lieu. Ce rapport ne contient ni le message de l'erreur, ni ce
qui était à l'écran, ni ton identifiant, ni aucune donnée de santé. Il reste sur
le même serveur, et il est effacé au bout de 14 jours.</p>
<h2>Combien de temps</h2>
<p>Tant que tu gardes l'application. Une photo vit le temps de son repas:
supprime le repas et la photo part avec lui, du serveur comme du téléphone.</p>
<p>La base de données est sauvegardée chaque jour, pour survivre à une panne. Les
sauvegardes sont conservées 90 jours au plus, puis effacées.</p>

<h2>Tout effacer</h2>
<p>Réglages, puis « Effacer toutes mes données ». Profil, repas, photos, poids et
conversations partent immédiatement et définitivement, du téléphone comme du
serveur. Tu n'as personne à contacter pour ça. Il en reste une trace dans les
sauvegardes déjà faites, jusqu'à leur effacement, 90 jours au plus. Elles ne
servent qu'à restaurer le service après une panne.</p>

<h2>Nous écrire</h2>
<p>Une question, une demande d'accès ou de suppression:
<a href="mailto:hello@gloups.app">hello@gloups.app</a>.</p>
</body>
</html>`;

export const privacyApi = HttpApiGroup.make('privacy')
  .add(HttpApiEndpoint.get('page', '/privacy', { success: Html }))
  .middleware(Public);

export const privacyPage = Effect.succeed(
  HttpServerResponse.text(PAGE, {
    contentType: 'text/html; charset=utf-8',
    headers: { 'cache-control': 'public, max-age=3600' },
  }),
);
