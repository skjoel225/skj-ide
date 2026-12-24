export const APP_VERSION = '1.4.0'

export const WHATS_NEW = [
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
