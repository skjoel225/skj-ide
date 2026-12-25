export const APP_VERSION = '1.6.2'

export const WHATS_NEW = [
  {
    title: 'Correctif 1.6.2 — ouverture des fichiers au simple clic',
    items: [
      'Dans l’explorateur, un simple clic sur un fichier l’ouvre immédiatement (fini le double-clic ou les clics répétés).',
      'Les clics rapides ou le double-clic ne créent plus de doublons d’onglets et ne relancent pas plusieurs lectures en parallèle.',
      'Lecture des images asynchrone pour un affichage plus fluide, en local comme en collaboration.',
    ],
  },
  {
    title: 'Correctif 1.6.1 — les images s’affichent dans l’éditeur',
    items: [
      'Les fichiers image (JPG, PNG, GIF, WebP, SVG, BMP, ICO, AVIF…) s’ouvrent désormais dans un aperçu intégré au lieu d’être décodés comme du texte illisible.',
      'Barre d’outils d’aperçu : dimensions, poids du fichier, zoom avant/arrière, ajustement à la fenêtre, taille réelle 100 % et double-clic pour basculer.',
      'Les images du dossier de l’hôte s’affichent aussi chez les invités en collaboration, avec le badge « Hôte ».',
    ],
  },
  {
    title: 'Collaboration miroir 1.6.0 — terminal et SKJ Code partagés en direct',
    items: [
      'Les invités voient le dossier, les fichiers, le terminal et l’agent SKJ Code de l’hôte exactement comme lui, en temps réel (grille du terminal calée sur celle de l’hôte).',
      'Ce que les invités tapent dans le terminal ou dans SKJ Code est envoyé directement à l’hôte : l’agent s’exécute avec sa configuration, sans clé API ni installation côté invité.',
      'Les pointeurs de tous les participants (flèche colorée + pseudo) se déplacent en direct sur toute la fenêtre de l’application, comme sur un écran partagé.',
      'À la fin de la session, l’invité retrouve automatiquement son propre dossier, ses onglets, son terminal et son agent locaux ; l’hôte retrouve son interface normale.',
    ],
  },
  {
    title: 'Correctif 1.5.1 — suivi des curseurs',
    items: [
      'Les curseurs des collaborateurs s’affichent désormais à la position exacte avec une barre colorée et le nom du participant.',
      'Les sélections distantes sont surlignées et la position est envoyée automatiquement dès l’ouverture d’un fichier ou l’arrivée dans la session, sans attendre un mouvement de souris.',
    ],
  },
  {
    title: 'Collaboration en temps réel',
    items: [
      'Suivi des curseurs et des sélections des collaborateurs directement dans l’éditeur (couleur et nom de chaque participant, y compris quand on ouvre le fichier après eux).',
      'Panneau de collaboration dans la barre de titre : participants en ligne, chat textuel, partage du terminal actif en lecture seule.',
      'Invitation par lien skj-ide://join/CODE (ou par code à 8 caractères) — le lien ouvre l’application et préremplit la session à rejoindre.',
    ],
  },
  {
    title: 'Git avancé & GitHub',
    items: [
      'Contrôle de source enrichi : onglets Modifications / Historique / Branches, graphe des branches, commits, tags, stash (créer, appliquer, supprimer).',
      'Indexation bloc par bloc (hunk) dans le diff, résolution des conflits (« Mien » / « Leur »), blame Git inline dans l’éditeur.',
      'Panneau GitHub : issues et pull requests ouvertes du dépôt, authentification guidée pour push/pull (jetons GitHub, gestionnaire d’identifiants).',
    ],
  },
  {
    title: 'Confort & SKJ Code',
    items: [
      'Historique local des fichiers : un instantané est conservé à chaque sauvegarde, avec comparaison et restauration.',
      'Espaces de travail enregistrés : dossiers ouverts + disposition de l’interface, à restaurer en un clic.',
      'SKJ Code : envoi du fichier actif et de la position du curseur en un clic, historique des demandes envoyées (renommer, renvoyer).',
    ],
  },
  {
    title: 'SKJ Code intégré',
    items: [
      'L’ancien agent IA est remplacé par SKJ Code dans le panneau de droite.',
      'Collage fiable avec Ctrl+V, Ctrl+Shift+V, Shift+Insert et clic droit (y compris dans les dialogues de clé API et de recherche).',
    ],
  },

  {
    title: 'Erreurs IA du terminal',
    items: [
      'Nouvel onglet « Erreurs IA » : les erreurs du terminal sont traduites et expliquées automatiquement, avec cause probable, étapes de correction et vérification.',
      'Fournisseurs au choix : Groq, OpenAI, Anthropic ou Ollama local — clé personnelle stockée localement et chiffrée.',
      'Résumé « En bref » repliable, bouton « Corriger avec SKJ Code », marquer comme résolue, filtrer par terminal, secrets masqués avant envoi.',
    ],
  },
  {
    title: 'Interface & confort',
    items: [
      'Panneau terminal redimensionnable : glissez le bord supérieur, double-clic pour réinitialiser.',
      'Interface professionnelle : icônes vectorielles, badges de types de fichiers, palette neutre avec un seul accent bleu.',
      'Mise en page mémorisée au redémarrage (largeurs, panneaux, onglets terminal, vue active).',
    ],
  },
  {
    title: 'Éditeur, terminal & fiabilité',
    items: [
      'Aperçu Markdown côte à côte et aperçu HTML intégré, plan du fichier (symboles), fil d’Ariane, comparaison de deux fichiers.',
      'Actions IA sur une sélection : clic droit → Expliquer, Refactorer, Générer des tests, Envoyer à SKJ Code.',
      'Terminal : recherche Ctrl+F, division côte à côte, renommage d’onglet, shell par défaut, relance, historique des commandes.',
      'Notifications internes et Windows, navigation Alt+←/→, Ctrl+Shift+T, Ctrl+Tab, glisser-déposer (onglets, fichiers, depuis Windows).',
    ],
  },
]

export default WHATS_NEW
