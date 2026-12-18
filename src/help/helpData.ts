export type HelpSectionId =
  | 'guides'
  | 'wildcards'
  | 'statuses'
  | 'tours'
  | 'shortcuts'
  | 'troubleshoot';

export type HelpActionId =
  | 'open-nlp'
  | 'open-connector'
  | 'open-bridge'
  | 'open-projects'
  | 'open-sim-speed'
  | 'fit-view'
  | 'start-tour-welcome'
  | 'start-tour-live'
  | 'start-tour-debug';

export interface HelpGuideStep {
  title: string;
  body: string;
}

export interface HelpGuide {
  id: string;
  title: string;
  category: string;
  summary: string;
  readTime: string;
  keywords: string[];
  steps: HelpGuideStep[];
  tip?: string;
  action?: { label: string; id: HelpActionId };
}

export interface HelpShortcut {
  keys: string[];
  label: string;
  detail: string;
  group: 'Navigation' | 'Édition' | 'Exécution' | 'Outils';
}

export interface HelpTourStep {
  id: string;
  selector: string;
  title: string;
  body: string;
  placement?: 'top' | 'bottom' | 'left' | 'right';
}

export interface HelpTour {
  id: 'welcome' | 'live-bridge' | 'debugger';
  title: string;
  summary: string;
  duration: string;
  steps: HelpTourStep[];
}

export interface HelpTroubleshootItem {
  id: string;
  symptom: string;
  cause: string;
  checks: string[];
  action?: { label: string; id: HelpActionId };
}

export interface HelpStatusReference {
  key: string;
  label: string;
  actionHint: string;
  description: string;
}

export interface HelpSyncReference {
  key: 'demo' | 'offline' | 'connected' | 'live' | 'syncing';
  title: string;
  description: string;
}

export interface HelpProgress {
  readGuides: string[];
  completedTours: string[];
}

const HELP_STORAGE_KEY = 'kjl_help_progress_v1';

export function loadHelpProgress(): HelpProgress {
  try {
    const raw = localStorage.getItem(HELP_STORAGE_KEY);
    if (!raw) return { readGuides: [], completedTours: [] };
    const parsed = JSON.parse(raw) as Partial<HelpProgress>;
    return {
      readGuides: Array.isArray(parsed.readGuides) ? parsed.readGuides.filter((x): x is string => typeof x === 'string') : [],
      completedTours: Array.isArray(parsed.completedTours) ? parsed.completedTours.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { readGuides: [], completedTours: [] };
  }
}

export function saveHelpProgress(progress: HelpProgress): void {
  try {
    localStorage.setItem(HELP_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // ignore storage quota errors
  }
}

export const HELP_GUIDES: HelpGuide[] = [
  {
    id: 'quickstart',
    title: 'Démarrage rapide sur le canvas',
    category: 'Bases',
    summary: 'Construisez, reliez, exécutez et sauvegardez un workflow AutoCAD complet en quelques minutes.',
    readTime: '2 min',
    keywords: ['debut', 'canvas', 'noeud', 'brique', 'template', 'sauvegarde', 'projet', 'json', 'fil', 'connexion'],
    steps: [
      {
        title: 'Ajouter des nœuds ou un modèle prêt à l’emploi',
        body: 'Glissez un nœud depuis la bibliothèque à gauche (ou double-cliquez dessus), ou ouvrez le menu Templates dans la barre supérieure pour démarrer d’un graphe complet.',
      },
      {
        title: 'Connecter les ports typés',
        body: 'Tirez un lien d’un port de sortie (droite) vers un port d’entrée (gauche). Les couleurs reflètent les types de données (CadDocument, SelectionSet, List, Dictionary, String).',
      },
      {
        title: 'Exécuter en toute sécurité',
        body: 'Laissez le mode DRY-RUN actif pour simuler sans modifier le DWG. Cliquez sur Exécuter (Ctrl+Entrée) ou sur le badge PRÊT d’un nœud isolé.',
      },
      {
        title: 'Sauvegarder un projet complet',
        body: 'Utilisez le bouton Projet dans l’en-tête pour créer un instantané local ou exporter un bundle .kjlproject.json incluant le graphe, les points d’arrêt et vos profils QA.',
      },
    ],
    tip: 'Double-cliquez sur le nom du workflow dans la barre du haut pour le renommer. La sauvegarde locale s’effectue automatiquement.',
    action: { label: 'Gérer les projets & instantanés', id: 'open-projects' },
  },
  {
    id: 'wildcards',
    title: 'Ciblage réel AutoCAD & jokers (* ?)',
    category: 'Sélection',
    summary: 'Sélectionnez des calques, blocs, types DXF ou attributs par liste réelle AutoCAD, préfixe, suffixe ou liste CSV.',
    readTime: '2 min',
    keywords: ['joker', 'wildcard', 'etoile', 'prefixe', 'suffixe', 'calque', 'bloc', 'layer', 'block', 'csv', 'motif', 'pt-'],
    steps: [
      {
        title: 'Choisir directement dans le DWG actif',
        body: 'Dans les nœuds et briques (Selection.ByLayer, Selection.ByBlockName, CountBlock, ChangeLayer, etc.), ouvrez la liste déroulante pour voir les entités réellement présentes dans le DWG.',
      },
      {
        title: 'Utiliser les jokers AutoCAD * et ?',
        body: 'Saisissez * pour remplacer zéro ou plusieurs caractères (PT-*, *-STRUCT, *n*), et ? pour remplacer exactement un caractère (COL-3??). La comparaison ignore la casse par défaut.',
      },
      {
        title: 'Combiner plusieurs motifs',
        body: 'Séparez plusieurs noms ou motifs par une virgule ou un point-virgule : PT-*, POTEAU-01, *-NORD. Chaque motif est évalué puis fusionné.',
      },
    ],
    tip: 'Utilisez l’onglet « Testeur * ? » dans ce centre d’aide pour tester immédiatement vos motifs sur les calques et blocs chargés.',
  },
  {
    id: 'chains',
    title: 'Chaîner des listes & rollback atomique',
    category: 'Automatisation',
    summary: 'Enchaînez des listes dynamiques de calques/blocs et des séquences d’actions avec retour arrière global en cas d’erreur.',
    readTime: '3 min',
    keywords: ['liste', 'foreach', 'boucle', 'sequence', 'chaine', 'rollback', 'atomique', 'tableau', 'erreur', 'batch'],
    steps: [
      {
        title: 'Générer une liste depuis un motif AutoCAD',
        body: 'Le nœud list.fromPattern résout un motif joker (ex. PT-* ou *-ELEC) en une liste exploitable de calques, de blocs ou de types présents dans le DWG.',
      },
      {
        title: 'Itérer avec pipe.forEachList ou pipe.foreach',
        body: 'Branchez une liste en entrée de pipe.forEachList pour exécuter la même opération sur chaque élément et obtenir un tableau consolidé + une trace détaillée par item.',
      },
      {
        title: 'Enchaîner plusieurs actions via pipe.sequence',
        body: 'Configurez plusieurs étapes ordonnées dans l’éditeur de séquence. Activez rollbackOnError pour annuler globalement l’ensemble des modifications si une étape échoue.',
      },
    ],
    tip: 'Chaque nœud de boucle affiche son état sur son badge interactif : OK, WARN (erreur gérée) ou ERR. (échec avec rollback).',
  },
  {
    id: 'bridge',
    title: 'Bridge C# & synchronisation AutoCAD LIVE',
    category: 'Connexion',
    summary: 'Passez du mode Démo local à une connexion HTTP réelle (127.0.0.1) vers AutoCAD 2015–2027 sans fallback simulé.',
    readTime: '3 min',
    keywords: ['bridge', 'live', 'autocad', 'http', 'port', 'plugin', 'c#', 'sync', 'radar', 'hors-ligne', '127.0.0.1'],
    steps: [
      {
        title: 'Vérifier et déployer le plugin dans Bridge Studio',
        body: 'Ouvrez Bridge C# depuis le rail gauche pour compiler, exécuter les vérifications et déployer le bundle Autoloader correspondant à votre version AutoCAD.',
      },
      {
        title: 'Basculer en mode Bridge Réel (Live)',
        body: 'Cliquez sur le bouton Connecteur dans la barre supérieure, choisissez Bridge Réel (Live · 0 mock), puis lancez Ping HTTP réel ou les 12 tests réels.',
      },
      {
        title: 'Lire l’indicateur de synchronisation sur chaque nœud',
        body: 'Un point vert avec onde radar confirme que le nœud a été exécuté en direct sur AutoCAD. Un point bleu indique le Bridge connecté ; un cercle ambre signale un Bridge hors-ligne.',
      },
    ],
    tip: 'En mode LIVE, cliquez directement sur le point de synchronisation d’un nœud pour relancer une synchronisation réelle du DWG actif.',
    action: { label: 'Ouvrir le Connecteur AutoCAD', id: 'open-connector' },
  },
  {
    id: 'debugger',
    title: 'Débogueur pas-à-pas, vitesse & QA/QC',
    category: 'Qualité',
    summary: 'Posez des points d’arrêt (F9), inspectez les données entre les ports et ajustez la cadence des animations.',
    readTime: '2 min',
    keywords: ['debug', 'debogueur', 'pause', 'breakpoint', 'f9', 'f10', 'vitesse', 'animation', 'simulation', 'qa', 'qc'],
    steps: [
      {
        title: 'Poser un point d’arrêt',
        body: 'Sélectionnez un nœud et appuyez sur F9 (ou cliquez sur le point rond dans les actions rapides du nœud). Une marque rouge apparaît à côté de son titre.',
      },
      {
        title: 'Avancer pas à pas',
        body: 'Cliquez sur Debug pour lancer l’exécution jusqu’au premier arrêt. Utilisez F10 pour avancer d’un nœud, F5 pour continuer ou Maj+F5 pour arrêter.',
      },
      {
        title: 'Inspecter les données transitant dans chaque port',
        body: 'Quand l’exécution est en pause, sélectionnez un nœud ou un lien pour inspecter son contenu réel (entités, listes, compteurs, avertissements QA).',
      },
      {
        title: 'Régler la vitesse et les animations',
        body: 'Ouvrez le compteur de vitesse dans l’en-tête pour ralentir le passage entre nœuds (idéal pour suivre le flux) ou activer/désactiver les animations intelligentes.',
      },
    ],
    action: { label: 'Régler la vitesse de simulation', id: 'open-sim-speed' },
  },
  {
    id: 'studios',
    title: 'Studios autonomes, briques & Assistant NLP',
    category: 'Productivité',
    summary: 'Utilisez les mêmes services CAD hors graphe via les 9 Studios ou générez un workflow entier depuis une phrase en français.',
    readTime: '2 min',
    keywords: ['studio', 'brique', 'pipeline', 'nlp', 'assistant', 'ctrl+k', 'python', 'excel', 'batch', 'calques'],
    steps: [
      {
        title: 'Mode A (Studios) ⇄ Mode B (Workflow)',
        body: 'Le rail vertical à gauche donne accès aux Studios Sélection, Calques, Blocs, Géométrie, Python, Excel, QA/QC, Batch et Architecture. Ils s’exécutent sur le même DWG actif.',
      },
      {
        title: 'Composer des briques dans un nœud',
        body: 'Glissez des briques depuis l’onglet Briques de la bibliothèque sur un nœud pour enrichir son pipeline interne (options, sous-tâches, auxiliaires).',
      },
      {
        title: 'Décrire un workflow en français (Ctrl+K)',
        body: 'Appuyez sur Ctrl+K pour ouvrir l’Assistant NLP, saisissez votre objectif (ex. « sélectionner les blocs PT-* puis exporter vers Excel ») et insérez le graphe généré.',
      },
    ],
    action: { label: 'Ouvrir l’Assistant NLP', id: 'open-nlp' },
  },
];

export const HELP_SHORTCUTS: HelpShortcut[] = [
  { keys: ['F1'], label: 'Centre d’aide', detail: 'Ouvre ou ferme ce centre d’aide interactif', group: 'Outils' },
  { keys: ['?'], label: 'Aide rapide', detail: 'Raccourci direct hors champ de saisie', group: 'Outils' },
  { keys: ['Ctrl', 'K'], label: 'Assistant NLP', detail: 'Génère un workflow à partir d’une consigne en français', group: 'Outils' },
  { keys: ['Ctrl', 'B'], label: 'Panneaux latéraux', detail: 'Masque ou réaffiche la bibliothèque et l’inspecteur', group: 'Navigation' },
  { keys: ['F'], label: 'Ajuster la vue', detail: 'Recentre le zoom sur l’ensemble des nœuds', group: 'Navigation' },
  { keys: ['L'], label: 'Auto-layout', detail: 'Réorganise automatiquement le graphe en colonnes', group: 'Navigation' },
  { keys: ['Échap'], label: 'Fermer / désélectionner', detail: 'Ferme la fenêtre active ou vide la sélection', group: 'Navigation' },
  { keys: ['Ctrl', 'Z'], label: 'Annuler', detail: 'Annule la dernière action sur le graphe', group: 'Édition' },
  { keys: ['Ctrl', 'Y'], label: 'Rétablir', detail: 'Rétablit une action annulée (ou Ctrl+Maj+Z)', group: 'Édition' },
  { keys: ['Ctrl', 'A'], label: 'Tout sélectionner', detail: 'Sélectionne tous les nœuds du workflow', group: 'Édition' },
  { keys: ['Ctrl', 'D'], label: 'Dupliquer', detail: 'Duplique les nœuds actuellement sélectionnés', group: 'Édition' },
  { keys: ['Suppr'], label: 'Supprimer', detail: 'Supprime les nœuds ou le lien sélectionné', group: 'Édition' },
  { keys: ['Ctrl', 'Entrée'], label: 'Exécuter tout', detail: 'Lance l’exécution complète du graphe', group: 'Exécution' },
  { keys: ['F5'], label: 'Lancer / Continuer', detail: 'Démarre le graphe ou reprend après une pause', group: 'Exécution' },
  { keys: ['Maj', 'F5'], label: 'Arrêter', detail: 'Interrompt l’exécution ou le débogage actif', group: 'Exécution' },
  { keys: ['F9'], label: 'Point d’arrêt', detail: 'Active ou retire un point d’arrêt sur le nœud sélectionné', group: 'Exécution' },
  { keys: ['F10'], label: 'Pas suivant', detail: 'Avance d’un nœud lorsque le débogueur est en pause', group: 'Exécution' },
];

export const HELP_STATUS_BADGES: HelpStatusReference[] = [
  {
    key: 'idle',
    label: 'PRÊT',
    actionHint: 'Clic : exécuter ce nœud',
    description: 'Le nœud est configuré et prêt à être exécuté individuellement ou dans le graphe.',
  },
  {
    key: 'receiving',
    label: 'FLUX',
    actionHint: 'Clic : inspecter',
    description: 'Des données entrantes arrivent actuellement depuis un nœud amont.',
  },
  {
    key: 'running',
    label: 'EXÉC.',
    actionHint: 'En cours…',
    description: 'Le nœud exécute son traitement (local ou Bridge AutoCAD Live).',
  },
  {
    key: 'paused',
    label: 'PAUSE',
    actionHint: 'Clic : inspecter',
    description: 'Exécution suspendue sur un point d’arrêt (F9) pour examiner les entrées/sorties.',
  },
  {
    key: 'waiting',
    label: 'ATT.',
    actionHint: 'Clic : inspecter',
    description: 'Le nœud attend une confirmation avant d’appliquer une modification.',
  },
  {
    key: 'success',
    label: 'OK',
    actionHint: 'Clic : relancer',
    description: 'Exécution réussie. Survolez le badge pour lire le temps d’exécution en ms.',
  },
  {
    key: 'warning',
    label: 'WARN',
    actionHint: 'Clic : inspecter',
    description: 'Terminé avec un avertissement (ex. filtre vide, contrôle QA partiel ou rollback géré).',
  },
  {
    key: 'error',
    label: 'ERR.',
    actionHint: 'Clic : réessayer',
    description: 'Une erreur a interrompu le nœud. Cliquez pour relancer après correction.',
  },
  {
    key: 'skipped',
    label: 'IGN.',
    actionHint: 'Clic : exécuter',
    description: 'Nœud ignoré pendant la branche précédente (condition non satisfaite).',
  },
];

export const HELP_SYNC_STATES: HelpSyncReference[] = [
  {
    key: 'demo',
    title: 'Mode démo local',
    description: 'Aucune connexion AutoCAD active : le nœud travaille sur le jeu de données DWG local d’exemple.',
  },
  {
    key: 'offline',
    title: 'Bridge hors-ligne',
    description: 'Le mode Live est demandé mais le plugin HTTP local ne répond pas. Cliquez pour tenter une reconnexion.',
  },
  {
    key: 'connected',
    title: 'Bridge connecté',
    description: 'Le plugin AutoCAD répond sur 127.0.0.1, mais ce nœud n’a pas encore été exécuté en direct.',
  },
  {
    key: 'live',
    title: 'Synchronisé en direct',
    description: 'Le nœud a réellement dialogué avec AutoCAD. Cliquez sur le point pour resynchroniser le DWG actif.',
  },
  {
    key: 'syncing',
    title: 'Synchronisation en cours',
    description: 'Échange HTTP en cours avec la session AutoCAD active.',
  },
];

export const HELP_TOURS: HelpTour[] = [
  {
    id: 'welcome',
    title: 'Découverte de l’atelier',
    summary: 'Parcourez les zones essentielles du canvas, des outils et des contrôles de l’application.',
    duration: '1 min',
    steps: [
      {
        id: 'library',
        selector: '[data-tour="library-panel"]',
        title: 'Bibliothèque Nœuds & Briques',
        body: 'Glissez des nœuds sur le canvas ou ajoutez des briques internes pour enrichir un pipeline. Utilisez la recherche pour filtrer par nom ou commande AutoCAD.',
        placement: 'right',
      },
      {
        id: 'canvas',
        selector: '[data-tour="canvas-area"]',
        title: 'Canvas & badges interactifs',
        body: 'Chaque nœud dispose d’un badge d’état cliquable (PRÊT, OK, ERR., PAUSE) et d’un indicateur radar de synchronisation AutoCAD réelle.',
        placement: 'bottom',
      },
      {
        id: 'inspector',
        selector: '[data-tour="inspector-panel"]',
        title: 'Inspecteur & données des ports',
        body: 'Cliquez sur un nœud ou un lien pour configurer ses paramètres, ses motifs jokers (* ?) et inspecter les valeurs produites.',
        placement: 'left',
      },
      {
        id: 'nlp',
        selector: '[data-tour="header-nlp"]',
        title: 'Assistant NLP (Ctrl+K)',
        body: 'Décrivez un besoin en français pour générer automatiquement un workflow structuré prêt à exécuter.',
        placement: 'bottom',
      },
      {
        id: 'project',
        selector: '[data-tour="header-project"]',
        title: 'Projets & instantanés JSON',
        body: 'Créez des instantanés locaux ou exportez un projet complet (.kjlproject.json) avec vos workflows, points d’arrêt et profils QA.',
        placement: 'bottom',
      },
      {
        id: 'connector',
        selector: '[data-tour="header-connector"]',
        title: 'Connecteur AutoCAD Live',
        body: 'Basculez entre le mode Démo local et le Bridge HTTP réel connecté à votre session AutoCAD 2015–2027.',
        placement: 'bottom',
      },
    ],
  },
  {
    id: 'live-bridge',
    title: 'Connecter AutoCAD en direct',
    summary: 'Identifiez les deux boutons essentiels pour compiler, tester et relier le plugin C# réel.',
    duration: '30 s',
    steps: [
      {
        id: 'bridge-studio',
        selector: '[data-tour="header-bridge"]',
        title: 'Ouvrir Bridge C# Studio',
        body: 'Compilez, vérifiez et déployez le bundle Autoloader correspondant à votre version d’AutoCAD (2015–2027).',
        placement: 'bottom',
      },
      {
        id: 'connector-modal',
        selector: '[data-tour="header-connector"]',
        title: 'Activer le mode Live & tester',
        body: 'Choisissez Bridge Réel (Live · 0 mock), vérifiez le port 127.0.0.1 et lancez les 12 tests réels pour valider la connexion.',
        placement: 'bottom',
      },
      {
        id: 'canvas-sync',
        selector: '[data-tour="canvas-area"]',
        title: 'Lire les indicateurs radar',
        body: 'Une fois synchronisé, le point vert à gauche du badge de chaque nœud pulse doucement et permet de resynchroniser le DWG en un clic.',
        placement: 'bottom',
      },
    ],
  },
  {
    id: 'debugger',
    title: 'Maîtriser le débogueur pas-à-pas',
    summary: 'Apprenez à sécuriser vos tests, ralentir la simulation et inspecter chaque nœud pas à pas.',
    duration: '40 s',
    steps: [
      {
        id: 'dryrun',
        selector: '[data-tour="header-dryrun"]',
        title: 'DRY-RUN vs ÉCRITURE',
        body: 'Gardez DRY-RUN activé pour valider un graphe sans modifier le DWG. Passez en ÉCRITURE uniquement lorsque le flux est vérifié.',
        placement: 'bottom',
      },
      {
        id: 'speed',
        selector: '[data-tour="header-speed"]',
        title: 'Vitesse de simulation',
        body: 'Ajustez le délai entre nœuds et les animations intelligentes pour suivre visuellement le passage des données.',
        placement: 'bottom',
      },
      {
        id: 'debug-btn',
        selector: '[data-tour="header-debug"]',
        title: 'Mode Debug pas à pas',
        body: 'Posez un point d’arrêt (F9) puis cliquez sur Debug. Avancez avec F10 et inspectez les données entre chaque nœud.',
        placement: 'bottom',
      },
      {
        id: 'run-btn',
        selector: '[data-tour="header-run"]',
        title: 'Exécution complète',
        body: 'Lancez l’ensemble du workflow (Ctrl+Entrée ou F5). En cas d’erreur dans une boucle atomique, le rollback restaure l’état initial.',
        placement: 'bottom',
      },
    ],
  },
];

export const HELP_TROUBLESHOOT: HelpTroubleshootItem[] = [
  {
    id: 'bridge-offline',
    symptom: 'Le connecteur indique « LIVE hors-ligne » ou le point de sync est ambre',
    cause: 'Le plugin Bridge C# ne répond pas encore sur 127.0.0.1 au port configuré ou AutoCAD n’est pas démarré.',
    checks: [
      'Vérifiez qu’AutoCAD est ouvert avec un dessin actif et que la commande START du plugin a été lancée.',
      'Ouvrez le Connecteur AutoCAD et cliquez sur « Ping HTTP réel » pour diagnostiquer le port et détecter un éventuel conflit de plugin.',
      'Si le bundle n’est pas installé, déployez-le depuis Bridge C# Studio.',
    ],
    action: { label: 'Ouvrir le Connecteur AutoCAD', id: 'open-connector' },
  },
  {
    id: 'empty-wildcard',
    symptom: 'Un motif joker (* ou ?) ne retourne aucun calque ou bloc',
    cause: 'La saisie ne correspond ni aux noms exacts ni au préfixe/suffixe présent dans le DWG actif.',
    checks: [
      'Ouvrez l’onglet « Testeur * ? » ci-contre pour visualiser immédiatement les entités chargées qui correspondent.',
      'Vérifiez l’absence d’espace superflu avant/après une virgule ou un préfixe (ex. PT-*, pas PT- *).',
      'En mode LIVE, cliquez sur le point radar d’un nœud ou sur Sync DWG réel pour rafraîchir la liste AutoCAD.',
    ],
  },
  {
    id: 'paused-node',
    symptom: 'L’exécution semble figée sur un badge PAUSE ou ATT.',
    cause: 'Un point d’arrêt (F9) est actif ou un nœud destructif attend votre confirmation.',
    checks: [
      'Cliquez sur le badge PAUSE pour sélectionner le nœud et ouvrir la barre de débogage.',
      'Appuyez sur F10 pour avancer d’un nœud, F5 pour reprendre jusqu’à la fin, ou Maj+F5 pour annuler.',
      'Pour retirer le point d’arrêt, sélectionnez le nœud et appuyez sur F9.',
    ],
  },
  {
    id: 'missing-dwg-lists',
    symptom: 'La liste des blocs ou calques affiche des éléments d’exemple',
    cause: 'L’application est en mode Démo locale ou le dernier rafraîchissement Live a échoué.',
    checks: [
      'Vérifiez l’indicateur en haut à droite : il doit afficher « LIVE :port » en vert (et non « démo »).',
      'Lancez « Sync DWG réel » depuis le Connecteur AutoCAD pour charger les calques, blocs et types réels.',
    ],
    action: { label: 'Ouvrir Bridge C# Studio', id: 'open-bridge' },
  },
  {
    id: 'sequence-rollback',
    symptom: 'Une chaîne ForEach / Séquence affiche ERR. et aucune entité n’a changé',
    cause: 'L’option rollbackOnError a annulé l’ensemble du lot de façon atomique après l’échec d’un élément.',
    checks: [
      'Sélectionnez le nœud en erreur et ouvrez l’inspecteur pour lire la trace par élément.',
      'Corrigez l’élément ou le motif fautif, puis cliquez directement sur le badge ERR. pour réessayer.',
    ],
  },
];
