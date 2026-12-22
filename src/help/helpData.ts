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
  | 'open-miner'
  | 'open-twin'
  | 'open-diagnostic'
  | 'open-qa-studio'
  | 'open-blocks-studio'
  | 'open-templates'
  | 'fit-view'
  | 'start-tour-welcome'
  | 'start-tour-live'
  | 'start-tour-debug'
  | 'start-tour-smart';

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
  id: 'welcome' | 'live-bridge' | 'debugger' | 'smart';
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
    summary: 'Construisez, pré-visualisez avec le jumeau numérique, exécutez, diagnostiquez et sauvegardez un workflow AutoCAD complet en quelques minutes.',
    readTime: '3 min',
    keywords: ['debut', 'canvas', 'noeud', 'brique', 'template', 'sauvegarde', 'projet', 'json', 'fil', 'connexion', 'jumeau', 'pre-vol', 'diagnostic'],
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
        title: 'Simuler sans risque : DRY-RUN et Pré-vol',
        body: 'Laissez le mode DRY-RUN actif pour simuler sans modifier le DWG. Cliquez sur Pré-vol dans l’en-tête pour ouvrir le jumeau numérique : capture immuable, simulation hors-ligne, modifications prévues et niveau de risque.',
      },
      {
        title: 'Exécuter et analyser les incidents',
        body: 'Cliquez sur Exécuter (Ctrl+Entrée) ou sur le badge PRÊT d’un nœud isolé. En cas d’échec ou de faux succès (export vide, fichier absent, mode réel simulé), l’onglet Diagnostic s’ouvre avec les causes classées, les preuves et une enquête guidée.',
      },
      {
        title: 'Sauvegarder un projet complet',
        body: 'Utilisez le bouton Projet dans l’en-tête pour créer un instantané local ou exporter un bundle .kjlproject.json incluant le graphe, les points d’arrêt, vos profils QA et vos règles métier.',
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
    keywords: ['joker', 'wildcard', 'etoile', 'prefixe', 'suffixe', 'calque', 'bloc', 'layer', 'block', 'csv', 'motif', 'pt-', 'combobox', 'liste', 'repere', 'type'],
    steps: [
      {
        title: 'Choisir directement dans le DWG actif',
        body: 'Dans les nœuds, briques et éditeurs (Selection.ByLayer, Selection.ByBlockName, CountBlock, ChangeLayer, Séquence, Batch Rename), ouvrez la liste déroulante pour voir les entités réellement présentes dans le DWG. La recherche filtre les valeurs disponibles.',
      },
      {
        title: 'Utiliser les jokers AutoCAD * et ?',
        body: 'Saisissez * pour remplacer zéro ou plusieurs caractères (PT-*, *-STRUCT, *n*), et ? pour remplacer exactement un caractère (COL-3??). La comparaison ignore la casse par défaut.',
      },
      {
        title: 'Combiner plusieurs motifs',
        body: 'Séparez plusieurs noms ou motifs par une virgule ou un point-virgule : PT-*, POTEAU-01, *-NORD. Chaque motif est évalué puis fusionné dans les nœuds, briques, séquences et le testeur ci-contre.',
      },
    ],
    tip: 'Utilisez l’onglet « Testeur * ? » dans ce centre d’aide pour tester immédiatement vos motifs sur les calques, blocs, types DXF et repères MARK chargés.',
  },
  {
    id: 'chains',
    title: 'Chaîner des listes, séquences & rollback atomique',
    category: 'Automatisation',
    summary: 'Enchaînez des listes dynamiques de calques/blocs et des séquences d’actions avec l’éditeur dédié : presets, cibles calque/bloc/type/repère et retour arrière global en cas d’erreur.',
    readTime: '3 min',
    keywords: ['liste', 'foreach', 'boucle', 'sequence', 'chaine', 'rollback', 'atomique', 'tableau', 'erreur', 'batch', 'editeur', 'preset', 'cible', 'repere', 'mark', 'renumber', 'guard', 'overkill', 'flatten'],
    steps: [
      {
        title: 'Générer une liste depuis un motif AutoCAD',
        body: 'Le nœud list.fromPattern résout un motif joker ou une liste de motifs (ex. PT-*, POTEAU-01 ; *-ELEC) en une liste exploitable de calques, de blocs ou de types présents dans le DWG.',
      },
      {
        title: 'Itérer avec pipe.forEachList ou pipe.foreach',
        body: 'Branchez une liste en entrée de pipe.forEachList pour exécuter la même opération sur chaque élément et obtenir un tableau consolidé + une trace détaillée par item.',
      },
      {
        title: 'Configurer la séquence dans l’éditeur dédié',
        body: 'pipe.sequence ouvre l’éditeur de chaîne : choisissez un preset (Nettoyage & Standardisation, Inventaire & Renumérotation blocs, Contrôle QA strict avec rollback) ou composez vos étapes. Chaque étape cible un calque, un bloc, un type DXF ou un repère MARK, accepte une liste de motifs et propose : Filtrer, Compter, Changer de calque, Déplacer, Aplatir Z, Dédupliquer (OVERKILL), Renuméroter MARK, Auditer QA/QC ou Garde min/max. Ajoutez, dupliquez, réordonnez, désactivez ou supprimez les étapes.',
      },
      {
        title: 'Lire le résultat et sécuriser le rollback',
        body: 'Chaque étape produit une ligne de résultat (entrée, sortie, statut, durée ms, détail). Activez rollbackOnError pour annuler globalement toutes les modifications si une étape échoue ; une étape Garde hors bornes déclenche aussi un rollback atomique affiché dans la carte de statut.',
      },
    ],
    tip: 'Chaque nœud de boucle ou de séquence affiche son état sur son badge interactif : OK, WARN (erreur gérée) ou ERR. (échec avec rollback). En cas d’annulation atomique, aucune entité du lot n’est modifiée.',
  },
  {
    id: 'bridge',
    title: 'Bridge C# & sessions AutoCAD LIVE',
    category: 'Connexion',
    summary: 'Passez du mode Démo local à une connexion HTTP réelle (127.0.0.1) vers AutoCAD 2015–2027, détectez plusieurs sessions ouvertes et basculez de document sans fallback simulé.',
    readTime: '3 min',
    keywords: ['bridge', 'live', 'autocad', 'http', 'port', 'plugin', 'c#', 'sync', 'radar', 'hors-ligne', '127.0.0.1', 'session', 'multi', 'document', 'dwg', 'version', 'centre', 'basculer'],
    steps: [
      {
        title: 'Vérifier et déployer le plugin dans Bridge Studio',
        body: 'Ouvrez Bridge C# depuis le rail gauche pour compiler, exécuter les vérifications et déployer le bundle Autoloader correspondant à votre version AutoCAD (2015–2027).',
      },
      {
        title: 'Basculer en mode Bridge Réel (Live)',
        body: 'Cliquez sur le bouton Connecteur dans la barre supérieure, choisissez Bridge Réel (Live · 0 mock), puis lancez Ping HTTP réel ou les 12 tests réels. En cas de plusieurs instances, le Bridge explore automatiquement la plage de ports pour trouver la session active.',
      },
      {
        title: 'Détecter les sessions et changer de DWG',
        body: 'Le sélecteur « Sessions & DWG » et le Centre AutoCAD listent les versions installées, les sessions Bridge actives, les processus AutoCAD non pontés et les fichiers DWG ouverts. Sélectionnez une session ou un document pour basculer AutoCAD et le Studio sur ce fichier ; les documents ouverts sont suivis et le nom du document actif reste visible dans l’en-tête.',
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
    title: 'Débogueur pas-à-pas, vitesse & diagnostic',
    category: 'Qualité',
    summary: 'Posez des points d’arrêt (F9), inspectez les données entre les ports, réglez la cadence et laissez le diagnostic intelligent expliquer chaque échec.',
    readTime: '3 min',
    keywords: ['debug', 'debogueur', 'pause', 'breakpoint', 'f9', 'f10', 'vitesse', 'animation', 'simulation', 'qa', 'qc', 'diagnostic', 'erreur', 'enquete', 'cause'],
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
      {
        title: 'Analyser un échec avec l’onglet Diagnostic',
        body: 'Un badge ERR. ou WARN ouvre l’onglet Diagnostic avec les causes classées, les preuves, les entrées et les actions conseillées. Utilisez l’enquête guidée (Oui / Non / Je ne sais pas) pour éliminer les hypothèses et confirmer la cause.',
      },
    ],
    tip: 'Le diagnostic détecte aussi les faux succès : export Excel vide, fichier absent du dossier demandé, téléchargement bloqué ou résultat simulé alors que le mode réel était demandé.',
    action: { label: 'Ouvrir l’onglet Diagnostic', id: 'open-diagnostic' },
  },
  {
    id: 'studios',
    title: 'Studios autonomes, briques & Assistant NLP',
    category: 'Productivité',
    summary: 'Utilisez les mêmes services CAD hors graphe via les 9 Studios, enrichissez vos nœuds avec des briques ou générez un workflow entier depuis une phrase en français.',
    readTime: '3 min',
    keywords: ['studio', 'brique', 'pipeline', 'nlp', 'assistant', 'ctrl+k', 'python', 'excel', 'batch', 'calques', 'qaqc', 'blocs', 'renommage', 'rapport', 'narratif'],
    steps: [
      {
        title: 'Mode A (Studios) ⇄ Mode B (Workflow)',
        body: 'Le rail vertical à gauche donne accès aux Studios Sélection, Calques, Blocs, Géométrie, Python, Excel, QA/QC, Batch et Architecture. Ils s’exécutent sur le même DWG actif ; le Studio Blocs inclut le Batch Rename et le Studio QA/QC les règles métier, la réparation guidée et les rapports.',
      },
      {
        title: 'Composer des briques dans un nœud',
        body: 'Glissez des briques depuis l’onglet Briques de la bibliothèque sur un nœud pour enrichir son pipeline interne (options, sous-tâches, auxiliaires).',
      },
      {
        title: 'Décrire un workflow en français (Ctrl+K)',
        body: 'Appuyez sur Ctrl+K pour ouvrir l’Assistant NLP, saisissez votre objectif (ex. « sélectionner les blocs PT-* puis exporter vers Excel ») et insérez le graphe généré.',
      },
      {
        title: 'Exploiter les sorties intelligentes',
        body: 'Chaque exécution enrichit le Workflow Miner local (onglet Suggestions) et alimente le jumeau numérique, les diagnostics et les rapports QA/QC. Consultez les guides dédiés pour le Miner, le pré-vol, le diagnostic et la QA intelligente.',
      },
    ],
    action: { label: 'Ouvrir l’Assistant NLP', id: 'open-nlp' },
  },
  {
    id: 'workflow-miner',
    title: 'Workflow Miner : guide complet de l’apprentissage local',
    category: 'Intelligence locale',
    summary: 'L’application apprend de vos 80 dernières exécutions pour suggérer le nœud suivant, une brique, une chaîne apprise ou un modèle de départ — 100 % localement dans votre navigateur.',
    readTime: '4 min',
    keywords: ['miner', 'workflow miner', 'apprentissage', 'suggestion', 'suggestions', 'confiance', 'score', 'frequence', 'reussite', 'transition', 'brique', 'chaine apprise', 'modele integre', 'heuristique', 'local', 'confidentialite', '80', 'kjl_workflow_miner_v1', 'appliquer', 'annuler', 'effacer', 'contexte', 'terminal', 'historique', 'intelligence'],
    steps: [
      {
        title: 'Ce que le Miner apprend automatiquement',
        body: 'Après chaque exécution (simulation ou AutoCAD réel), le Miner enregistre localement le chemin des nœuds exécutés dans l’ordre topologique, les paramètres assainis (textes tronqués à 160 caractères), les briques actives, les transitions entre nœuds et le statut global (ok, partiel ou échoué). Seules les 80 dernières exécutions sont conservées.',
      },
      {
        title: 'Ouvrir le panneau Suggestions et lire les indicateurs',
        body: 'Ouvrez l’onglet « Suggestions » du panneau inférieur (ou cliquez sur le bouton d’action de ce guide). L’en-tête affiche le nombre d’exécutions apprises et réussies, ainsi que le nombre de liaisons, de briques et de séquences détectées. Le bouton « Effacer l’apprentissage » remet l’historique à zéro.',
      },
      {
        title: 'Choisir le bon contexte',
        body: 'Sélectionnez un nœud sur le canvas : les suggestions sont alors ancrées sur ce nœud (enchaînement suivant, brique à ajouter, chaîne à prolonger). Sans sélection, le Miner se base sur les nœuds terminaux du graphe. Si le canvas est vide, il propose un workflow de départ.',
      },
      {
        title: 'Comprendre les 4 types de suggestions',
        body: '• Nœud suivant : enchaînement appris après le nœud de contexte, avec les paramètres et briques récurrents. • Brique : brique fréquemment associée à ce type de nœud et pas encore attachée. • Chaîne apprise : séquence de 3 nœuds ou plus apprise depuis ce nœud, recréée avec ses paramètres et liens. • Modèle intégré : heuristique de démarrage par catégorie de nœud lorsque l’historique est insuffisant.',
      },
      {
        title: 'Interpréter la confiance et le classement',
        body: 'Chaque suggestion affiche une barre de confiance et sa raison. Le score combine le taux de réussite (65 %) et la fréquence d’apparition (35 %), puis les suggestions sont triées par pertinence et limitées aux 8 meilleures. Une suggestion n’apparaît que si elle a été observée suffisamment souvent dans le contexte courant.',
      },
      {
        title: 'Appliquer, annuler et corriger',
        body: 'Cliquez sur « Appliquer » : le nœud suivant est ajouté et relié au nœud de contexte, la brique est attachée (si elle n’est pas déjà présente), ou la chaîne complète est recréée avec ses liens. L’action est annulable avec Ctrl+Z, puis vous pouvez ajuster les paramètres et relancer un pré-vol ou un DRY-RUN avant l’écriture réelle.',
      },
      {
        title: 'Bonnes pratiques pour de meilleures suggestions',
        body: 'Exécutez plusieurs fois les workflows que vous utilisez réellement (2 à 3 exécutions suffisent souvent à dégager les motifs). Sélectionnez le nœud de départ avant d’ouvrir Suggestions pour cibler les propositions. Traitez le « Modèle intégré » comme un point de départ, jamais comme une vérité : vérifiez toujours les paramètres et les entrées.',
      },
      {
        title: 'Confidentialité, stockage et réinitialisation',
        body: 'Tout reste dans le navigateur, sous la clé localStorage kjl_workflow_miner_v1 : aucune donnée n’est envoyée à un serveur. « Effacer l’apprentissage » supprime uniquement les observations (avec confirmation) ; vos workflows, briques, projets et réglages sont conservés, et les modèles intégrés restent disponibles.',
      },
    ],
    tip: 'Le Workflow Miner ne modifie jamais un workflow tout seul : il propose, vous décidez. Vérifiez qu’une suggestion appliquée ne crée pas de doublon fonctionnel et testez-la en DRY-RUN.',
    action: { label: 'Ouvrir Workflow Miner (Suggestions)', id: 'open-miner' },
  },
  {
    id: 'digital-twin',
    title: 'Jumeau numérique & pré-vol prédictif',
    category: 'Intelligence locale',
    summary: 'Capturez un instantané immuable du dessin, simulez le workflow hors-ligne et obtenez les modifications prévues, les conflits et le niveau de risque avant toute écriture réelle.',
    readTime: '3 min',
    keywords: ['jumeau', 'numerique', 'twin', 'pre-vol', 'preflight', 'snapshot', 'instantane', 'empreinte', 'fingerprint', 'simulation', 'hors-ligne', 'risque', 'conflit', 'diff', 'ajout', 'modification', 'suppression', 'obsolete', 'stale', 'analyser', 'prediction'],
    steps: [
      {
        title: 'Lancer le pré-vol',
        body: 'Cliquez sur « Pré-vol » dans la barre supérieure (ou ouvrez l’onglet « Jumeau / Pré-vol » du panneau inférieur). Le panneau s’ouvre et vous propose « Analyser le jumeau ».',
      },
      {
        title: 'Comprendre la capture immuable',
        body: 'Le jumeau capture un instantané figé du dessin : entités, calques, blocs et document, avec une empreinte (fingerprint). Toute la simulation s’exécute ensuite en local, sans aucun appel réseau ni écriture DWG.',
      },
      {
        title: 'Analyser et lire le rapport prédictif',
        body: 'Cliquez sur « Analyser le jumeau ». L’application simule le workflow et affiche le score et le niveau de risque, les compteurs ajoutées / modifiées / supprimées / inchangées, la liste des modifications prévues et les conflits détectés (avec un filtre dédié).',
      },
      {
        title: 'Naviguer vers le nœud à l’origine d’un conflit',
        body: 'Dans la liste des modifications ou conflits, cliquez sur « Nœud » pour revenir au canvas, sélectionner et mettre en évidence le nœud concerné. Vous pouvez alors corriger ses paramètres ou son câblage avant l’exécution réelle.',
      },
      {
        title: 'Repérer un instantané obsolète',
        body: 'Si le graphe ou le dessin change après l’analyse, le badge « instantané modifié depuis » signale que le rapport ne reflète plus l’état courant. Relancez l’analyse pour obtenir une prédiction à jour.',
      },
      {
        title: 'Bonne séquence de travail',
        body: 'Pré-vol → lecture du risque et des conflits → correction éventuelle → DRY-RUN ou exécution réelle → nouvelle analyse après écriture. Le jumeau est particulièrement utile avant une séquence destructive (changement de calque massif, OVERKILL, renumérotation ou suppression).',
      },
    ],
    tip: 'Le pré-vol n’est pas une garantie d’absence d’erreur : il prédit les effets sur la base de l’instantané. Un conflit ou un risque élevé doit toujours être examiné avant de passer en écriture réelle.',
    action: { label: 'Ouvrir l’onglet Jumeau / Pré-vol', id: 'open-twin' },
  },
  {
    id: 'diagnostics',
    title: 'Diagnostic intelligent & enquête guidée',
    category: 'Qualité',
    summary: 'Comprenez chaque échec ou succès incomplet grâce à des causes classées par confiance, des preuves techniques, une enquête interactive Oui / Non / Je ne sais pas et des actions correctives.',
    readTime: '4 min',
    keywords: ['diagnostic', 'panneau', 'cause', 'hypothese', 'confiance', 'preuve', 'enquete', 'question', 'oui', 'non', 'je ne sais pas', 'faux succes', 'export', 'excel', 'xlsx', 'telechargement', 'fichier', 'absent', 'simulation', 'fallback', 'rollback', 'action', 'corriger', 'relancer', 'incident'],
    steps: [
      {
        title: 'Quand le diagnostic se déclenche',
        body: 'À chaque exécution, l’application analyse les échecs techniques mais aussi les faux succès : export vide, fichier annoncé mais absent du dossier demandé, téléchargement bloqué, résultat simulé alors que le mode réel était demandé, entrée vide ou incohérente. Chaque incident crée une entrée dans l’onglet Diagnostic.',
      },
      {
        title: 'Lire la synthèse d’un incident',
        body: 'L’onglet Diagnostic s’ouvre automatiquement et liste les incidents (badge Échec ou Incomplet). Pour l’incident sélectionné, lisez le titre, le résumé, la cause principale et les hypothèses classées avec leur pourcentage de confiance et leur barre de progression.',
      },
      {
        title: 'Répondre à l’enquête guidée',
        body: 'Utilisez les boutons Oui / Non / Je ne sais pas pour répondre à la question en cours (Question X sur Y, 5 questions maximum). Chaque réponse élimine ou renforce des hypothèses ; « Je ne sais pas » reste neutre et peut déclencher une vérification automatique à partir des faits techniques.',
      },
      {
        title: 'Comprendre la décision de l’enquête',
        body: 'Une cause est confirmée dès que sa confiance atteint 85 % ou que toutes les autres hypothèses passent sous 15 %. Si le nombre maximal de questions est atteint alors qu’une hypothèse dépasse 50 %, elle est retenue comme cause majoritaire ; sinon l’enquête se termine en « indéterminée » avec les hypothèses restantes. Vous pouvez relancer l’enquête à tout moment.',
      },
      {
        title: 'Examiner les preuves et les faits techniques',
        body: 'Dépliez la zone des preuves pour consulter les entrées, les faits techniques (compteurs, chemins, modes, variables) et les éléments cités par le diagnostic. Comme le tri est déterministe et local, vous pouvez comparer chaque hypothèse aux faits observés.',
      },
      {
        title: 'Appliquer l’action corrective',
        body: 'Quand une cause est confirmée, les actions recommandées deviennent disponibles : actions applicatives (ouvrir le Connecteur, aller au nœud, etc.) ou conseils à appliquer manuellement. Corrigez la cause, relancez le nœud ou le graphe, puis vérifiez que l’incident ne réapparaît plus. Le bouton « Effacer » vide la liste des diagnostics.',
      },
    ],
    tip: 'Exemple typique : un export Excel remplit le tableau mais ne produit pas le fichier. Le diagnostic distingue une erreur serveur XLSX, un téléchargement bloqué, des données invalides ou une pop-up bloquée, puis l’enquête vous aide à trancher.',
    action: { label: 'Ouvrir l’onglet Diagnostic', id: 'open-diagnostic' },
  },
  {
    id: 'smart-qa',
    title: 'QA/QC intelligente : réparation, règles NL & rapports',
    category: 'Qualité',
    summary: 'Transformez l’audit en plan d’action : réparation guidée avec preuves avant/après, règles métier écrites en français et rapport narratif avec Excel enrichi.',
    readTime: '4 min',
    keywords: ['qa', 'qc', 'reparation', 'guidee', 'preuve', 'avant', 'apres', 'regle', 'metier', 'langage', 'naturel', 'phrase', 'rapport', 'narratif', 'markdown', 'excel', 'enrichi', 'lot', 'batch', 'profil', 'conformite', 'anomalie', 'critique', 'majeure', 'mineure'],
    steps: [
      {
        title: 'Lancer un audit et lire le score',
        body: 'Ouvrez QA/QC Studio depuis le rail gauche, choisissez un profil (intégré ou personnalisé), puis cliquez sur « Lancer les contrôles ». Le score de conformité sur 100, les anomalies par sévérité et le tableau détaillé (règle, handle, attendu, réel, correction suggérée) sont mis à jour.',
      },
      {
        title: 'Réparer pas à pas avec preuve avant/après',
        body: 'Cliquez sur « Réparation guidée » : le panneau affiche Étape X / Y, la règle, l’entité, l’attendu, le réel, la correction suggérée, la preuve Avant et la preuve Après. Utilisez « Appliquer » en mode Démo ou « Corriger dans AutoCAD » en LIVE (après activation d’ÉCRITURE DWG), « Prendre acte (manuel) » pour les corrections non automatisées, « Ignorer » ou « Suivant ». Chaque action est tracée dans l’historique des réparations.',
      },
      {
        title: 'Ajouter des règles métier en langage naturel',
        body: 'Dans le bloc « Règles métier locales en langage naturel », saisissez une phrase française (ex. « Les textes doivent mesurer au moins 20 mm », « Aucune entité sur le calque DEFPOINTS », « Les blocs PT- doivent avoir un attribut MARK », « Les textes doivent être sur le calque ANNOTATIONS »). L’aperçu montre l’interprétation, la sévérité et la correction guidée ; cliquez sur « Interpréter & ajouter ». Vous pouvez activer/désactiver, changer la sévérité ou supprimer chaque règle. Les règles sont locales, persistées et incluses dans le projet et les rapports.',
      },
      {
        title: 'Exporter le rapport narratif',
        body: 'Cliquez sur « Aperçu récit » pour afficher le rapport narratif automatique (constats clés, recommandations), « Rapport MD » pour télécharger le Markdown complet et « CSV » pour les anomalies. Le bouton « Excel enrichi » produit un classeur à 6 feuilles incluant synthèse, anomalies, récit, plan d’action et règles métier.',
      },
      {
        title: 'Appliquer la même intelligence au lot (Batch)',
        body: 'Dans le Studio Batch, les règles métier locales actives sont évaluées et listées dans le rapport batch et l’Excel enrichi. Le rapport narratif automatique du lot et son export Markdown sont disponibles en plus de l’export Excel enrichi.',
      },
    ],
    tip: 'Les règles en langage naturel couvrent 8 familles : calque interdit, calque obligatoire, hauteur minimale de texte, attribut MARK requis, longueur nulle interdite, texte vide interdit, entités hors limites et doublons. Les règles non reconnues sont refusées avec un message explicite.',
    action: { label: 'Ouvrir QA/QC Studio', id: 'open-qa-studio' },
  },
  {
    id: 'blocks-rename',
    title: 'Renommage de blocs par lot (Batch Rename)',
    category: 'Sélection',
    summary: 'Renommez des blocs en masse avec un moteur déterministe : extraction ciblée, préfixes/suffixes, remplacements, normalisation, numérotation, détection de collisions et traçabilité.',
    readTime: '4 min',
    keywords: ['bloc', 'block', 'renommer', 'renommage', 'batch', 'rename', 'lot', 'extraction', 'motif', 'slice', 'position', 'separateur', 'prefixe', 'suffixe', 'remplacement', 'normalisation', 'numerotation', 'collision', 'preset', 'apercu', 'tracabilite', 'csv', 'journal', 'dry-run', 'bloctablerecord'],
    steps: [
      {
        title: 'Préparer le lot de blocs',
        body: 'Dans Block Manager (Studio Blocs), filtrez par motif, usage (utilisé/inutilisé) et type (statique, dynamique, XREF), puis cochez les blocs ou cliquez sur « Sélectionner filtrés ». Les blocs système ou anonymes sont protégés et ne peuvent pas être sélectionnés. Si aucun bloc n’est coché, le Batch Rename s’applique à tous les blocs filtrés.',
      },
      {
        title: 'Configurer les 4 étapes déterministes',
        body: 'Le moteur applique toujours : 1) Extraction ciblée (aucune, motif/texte, position/longueur ou séparateur) et préfixe/suffixe, 2) Remplacements (segment à remplacer, sensible à la casse ou non), 3) Normalisation (casse, espaces, compactage _/-, assainissement des caractères interdits AutoCAD), 4) Numérotation automatique (aucune, en cas de collision ou toujours) avec départ, largeur de padding et séparateur.',
      },
      {
        title: 'Contrôler l’aperçu, les collisions et les corrections manuelles',
        body: 'Le tableau d’aperçu montre l’ancien nom, l’extrait détecté, le nouveau nom et le statut (Valide, Inchangé ou erreur). Les noms invalides ou en collision sont signalés avant toute écriture ; la numérotation « En cas de collision » génère automatiquement des noms uniques. Vous pouvez corriger manuellement un nouveau nom ligne par ligne, puis réinitialiser les éditions manuelles.',
      },
      {
        title: 'Gérer et réutiliser les presets',
        body: 'La barre Presets contient des configurations prêtes à l’emploi et vos presets personnalisés. Cliquez sur un preset pour appliquer instantanément toutes les règles, saisissez un nom puis « Sauvegarder » pour créer le vôtre, ou supprimez un preset personnalisé (les presets intégrés restent disponibles).',
      },
      {
        title: 'Appliquer en sécurité et vérifier',
        body: 'Le bouton affiche le nombre de renommages prêts. En mode Démo local, l’aperçu s’applique sans AutoCAD. En LIVE avec Dry-Run, le plugin vérifie les définitions sans modifier le DWG ; activez ÉCRITURE DWG pour un renommage atomique réel des BlockTableRecord.Name. Le renommage unitaire au crayon reste disponible pour un seul bloc.',
      },
      {
        title: 'Tracer les opérations',
        body: 'Ouvrez « Journal » pour consulter la traçabilité des renommages (mode DÉMO, DRY-RUN ou LIVE COMMIT, paires ancien → nouveau, note) et exporter le journal en CSV. Le journal et les presets personnalisés sont conservés localement.',
      },
    ],
    tip: 'Avant un gros lot en LIVE, vérifiez toujours l’aperçu et les collisions, puis faites un Dry-Run. Les blocs système/anonymes et les XREF protégés sont volontairement exclus par sécurité.',
    action: { label: 'Ouvrir Block Manager (Studio Blocs)', id: 'open-blocks-studio' },
  },
  {
    id: 'polyline-vertices',
    title: 'Bloc aux sommets / intersections (lignes & polylignes)',
    category: 'Sélection',
    summary: 'Sélectionnez des lignes et/ou polylignes dans AutoCAD : extrayez leurs sommets/extrémités (tous, début+fin, début ou fin) et/ou leurs intersections (arcs inclus), triez les points (haut↔bas, gauche↔droite) puis insérez le bloc avec ses attributs détectés, libellés numériques/alphabétiques par orientation (axes verticaux/horizontaux) et rotation automatique.',
    readTime: '4 min',
    keywords: ['template', 'modele', 'ligne', 'lignes', 'polyligne', 'polyline', 'lwpolyline', 'arc', 'bulge', 'sommet', 'sommets', 'extremite', 'extrémité', 'intersection', 'noeud', 'bloc', 'block', 'attribut', 'attributs', 'mark', 'numerotation', 'numérotation', 'tri', 'gauche', 'droite', 'haut', 'bas', 'pt-a1', 'calque', 'structure', 'dry-run', 'live', 'bridge', 'selection interactive', 'annuler'],
    steps: [
      {
        title: 'Ouvrir le template prêt à l’emploi',
        body: 'Cliquez sur « Bloc aux sommets / intersections » dans le menu Templates (groupe Géométrie & BIM) ou sur le bouton épinglé dans la barre supérieure. Le graphe contient : Document actif → Sélection interactive → Garde (min 1) → Sommets / intersections d’axes → Insérer un bloc aux sommets → deux nœuds Observation (entités et nombre).',
      },
      {
        title: 'Cliquer les lignes et/ou polylignes dans AutoCAD',
        body: 'En Live, le nœud Sélection interactive lance une invite dans AutoCAD (« Sélectionnez les lignes et/ou polylignes dans AutoCAD : ») : cliquez les entités à traiter puis validez. Dans le nœud « Sommets / intersections d’axes », configurez les entités sources (lignes + polylignes, lignes seules ou polylignes seules), le mode de points (sommets/extrémités, intersections arcs inclus, ou les deux), le côté (tous les sommets, début et fin uniquement, début uniquement, fin uniquement), le filtre de calque et la tolérance.',
      },
      {
        title: 'Configurer le tri et la numérotation dans la brique',
        body: 'Dans « Insérer un bloc aux sommets », choisissez le bloc cible (PT-A1 par défaut), le calque, l’échelle et la rotation. La liste « Attribut à renseigner » affiche les attributs réellement détectés dans le bloc du DWG (ou du bloc de démo) : sélectionnez celui qui recevra le libellé. Paramétrez l’ordre de numérotation (Haut → bas ou Bas → haut, combiné à Gauche → droite ou Droite → gauche), le préfixe, le suffixe, le numéro de départ et le remplissage. Choix du type de libellé des axes verticaux et horizontaux (chiffres ou lettres A, B, C…) : chaque axe reçoit un seul libellé, propagé à tous ses points (ex. axes verticaux en A, B, C… de gauche à droite, axes horizontaux en 1, 2, 3… de haut en bas), et la rotation selon l’orientation (Auto : vertical 0° / horizontal 90°). L’option « Créer aussi les attributs vides manquants » ajoute TYPE, NIVEAU, etc. au bloc inséré.',
      },
      {
        title: 'Tester en Dry-run puis passer en Live',
        body: 'Laissez DRY-RUN actif et exécutez : la sélection interactive est demandée dans AutoCAD, mais aucun INSERT réel n’est envoyé ; l’aperçu montre les blocs prévus dans l’ordre trié avec leurs attributs numérotés. En Live avec Dry-run désactivé, le bridge crée chaque référence de bloc et ses AttributeReference (MARK renseigné, autres attributs du bloc présents) jusqu’à 5 000 points.',
      },
      {
        title: 'Après l’insertion',
        body: 'Contrôlez le nombre de blocs insérés et les coordonnées dans le journal ou via les nœuds Observation. Les insertions multiples sont séquentielles : vérifiez toujours l’aperçu Dry-run avant une écriture réelle.',
      },
    ],
    tip: 'Pour un cas « polyligne en arc + lignes d’axes », choisissez le mode « Intersections » (ou « Sommets / extrémités + intersections ») : les arcs de polyligne (bulges) sont résolus analytiquement. Les libellés et rotations distincts verticaux/horizontaux nécessitent que la sortie details du nœud d’extraction soit reliée à l’entrée details du nœud d’insertion (câblage présent dans le template). Un calque verrouillé ou gelé peut empêcher l’écriture des blocs en Live.',
    action: { label: 'Ouvrir le menu Templates', id: 'open-templates' },
  },
  {
    id: 'renommage-bloc-selectionne',
    title: 'Renommage bloc sélectionné (template)',
    category: 'Sélection',
    summary: 'Lancez une sélection interactive de blocs dans AutoCAD (clic, fenêtre, capture, ALL ou tout le dessin), attribuez un nom automatique de gauche à droite et de haut en bas, et appliquez échelle, rotation et décalage X/Y au point de base.',
    readTime: '4 min',
    keywords: ['template', 'modele', 'renommage', 'renommer', 'rename', 'bloc', 'blocs', 'block', 'insert', 'mark', 'attribut', 'selection interactive', 'fenetre', 'capture', 'all', 'tout', 'tous', 'gauche', 'droite', 'haut', 'bas', 'tri', 'prefixe', 'suffixe', 'echelle', 'rotation', 'decalage', 'point de base', 'excel', 'xlsx', 'dry-run', 'live'],
    steps: [
      {
        title: 'Ouvrir le template prêt à l’emploi',
        body: 'Cliquez sur « Renommage bloc sélectionné » dans le menu Templates (groupe Géométrie & BIM) ou sur le bouton épinglé dans la barre supérieure. Le graphe contient : Document actif → Sélection interactive → Garde (min 1) → Renommer blocs sélectionnés → export Excel (horodaté) → Observation (nombre).',
      },
      {
        title: 'Sélectionner les blocs dans AutoCAD',
        body: 'Par défaut, le nœud Sélection interactive lance une invite native dans AutoCAD : cliquez un ou plusieurs blocs, ou tracez une fenêtre/capture (zone active du dessin), ajoutez/retirez avec Shift, tapez ALL pour tout sélectionner dans le dessin puis Entrée. Pour une sélection automatique de tout l’espace modèle sans clic, choisissez « Tout le dessin (ALL automatique) » dans le paramètre Mode de sélection. Seules les références de bloc (INSERT) de la sélection sont traitées ; les lignes, textes et autres entités sont ignorés.',
      },
      {
        title: 'Nommage de gauche à droite et de haut en bas',
        body: 'Les blocs retenus sont triés ligne par ligne : hauteur Y décroissante (haut → bas), puis X croissante (gauche → droite), avec le handle comme départage. Le nœud « Renommer blocs sélectionnés » écrit le nom séquentiel dans l’attribut MARK de chaque bloc (créé automatiquement s’il est absent). Renseignez Préfixe (BLOC- par défaut), Suffixe, N° de départ (1) et Chiffres (zéro-padding, 2 par défaut) : BLOC-01, BLOC-02, BLOC-03…',
      },
      {
        title: 'Échelle, rotation et décalage du point de base',
        body: 'Les paramètres Échelle (1 = inchangé), Rotation ajoutée (°) et Décalage X / Y du point de base sont appliqués autour du point de base de chaque bloc : mise à l’échelle, puis rotation, puis translation du point d’insertion. Les valeurs par défaut laissent la géométrie inchangée. Le tableau de sortie liste N°, Handle, Ancien nom, Nouveau nom, Bloc, Calque, X, Y, Échelle, Rotation et Statut.',
      },
      {
        title: 'Tester en Dry-run puis exporter',
        body: 'Avec DRY-RUN actif, le plugin vérifie la sélection et prépare le renommage sans écrire dans le DWG (statut DRY-RUN). En LIVE avec ÉCRITURE DWG, les attributs MARK sont mis à jour et les transformations appliquées en une transaction atomique ; les blocs sur calque verrouillé sont ignorés. La branche Excel exporte le tableau au format XLSX sans écrasement silencieux (horodatage) ; en Démo locale, le tri et le nommage sont simulés pour l’aperçu.',
      },
    ],
    tip: 'Le nom est écrit dans l’attribut MARK de chaque référence de bloc (et non dans le nom de définition partagé du bloc) afin que chaque instance puisse porter un repère unique. Avant un lot important, vérifiez le tableau en Dry-run, puis contrôlez les blocs sur calques verrouillés ou sans attribut MARK.',
    action: { label: 'Ouvrir le menu Templates', id: 'open-templates' },
  },
  {
    id: 'implantation-poteaux',
    title: 'Implantation poteaux (axes → blocs + Excel/tableau)',
    category: 'Sélection',
    summary: 'Lancez une sélection interactive des axes dans AutoCAD, détectez toutes les intersections de lignes et polylignes, insérez un bloc poteau à chaque croisement et récupérez les coordonnées dans Excel ou dans un tableau AutoCAD natif.',
    readTime: '4 min',
    keywords: ['template', 'modele', 'implantation', 'poteau', 'poteaux', 'axe', 'axes', 'intersection', 'intersections', 'croisement', 'ligne', 'polyligne', 'calque', 'filtre', 'bloc', 'colonne', 'col-300', 'excel', 'xlsx', 'tableau', 'table', 'acad_table', 'selection interactive', 'fenetre', 'capture', 'all', 'dry-run', 'live'],
    steps: [
      {
        title: 'Ouvrir le template prêt à l’emploi',
        body: 'Cliquez sur « Implantation poteaux » dans le menu Templates (groupe Géométrie & BIM) ou sur le bouton épinglé de la barre supérieure. Le graphe contient : Document actif → Sélection interactive → Garde (min 1) → Intersections d’axes → Insertion du bloc poteau (COL-300 par défaut), avec deux branches de sortie : export Excel et insertion d’un tableau AutoCAD natif.',
      },
      {
        title: 'Sélectionner les axes dans AutoCAD',
        body: 'En Live, le nœud Sélection interactive lance une invite dans AutoCAD (« Sélectionnez les axes poteaux… »). Toutes les méthodes natives sont disponibles : clic unitaire, fenêtre (Window), capture (Crossing), Fence, ALL, ajout/retrait avec Shift… puis Entrée. Aucune sélection globale n’est forcée par l’application. La garde bloque si rien n’est retenu ou en cas d’annulation.',
      },
      {
        title: 'Filtrer et calculer les intersections',
        body: 'Le nœud « Intersections d’axes » analyse les LINE et LWPOLYLINE sélectionnées (polylignes fermées incluses) et produit un point par croisement. Les segments courbes des polylignes (bulges DXF) sont résolus analytiquement comme de vrais arcs : les blocs tombent exactement sur l’arc et non sur la corde. Renseignez « Calque(s) / motif » pour restreindre aux axes (ex. AXES-POTEAUX, AXES-*, *POTEAU*, ou plusieurs motifs séparés par des virgules ; laisser vide pour tous calques) et choisissez « Types analysés » (lignes + polylignes, lignes uniquement, polylignes uniquement). La tolérance de fusion (0,001 unité du dessin par défaut) ne fusionne que les points réellement confondus : deux intersections proches restent distinctes. Les axes parallèles ou colinéaires ne créent pas de point indéterminé. Les points sont triés de haut en bas puis de gauche à droite et repérés POT-01, POT-02…',
      },
      {
        title: 'Choisir le bloc poteau',
        body: 'Dans « Insérer un bloc aux sommets », choisissez la définition de bloc du poteau (COL-300 par défaut, ou COL-400, POTEAU-BA… présente dans le DWG), le calque (STRUCTURE par défaut), l’échelle et la rotation. En Live, le moteur vérifie que le bloc existe avant d’insérer un INSERT réel par intersection (jusqu’à 5 000 points).',
      },
      {
        title: 'Exporter vers Excel ou insérer un tableau AutoCAD',
        body: 'Les deux branches partent du même tableau de coordonnées (N°, Repère, X, Y, Z, Calque A, Calque B). Supprimez la branche inutile si vous n’en voulez qu’une : « Exporter vers Excel » génère un classeur XLSX sans écrasement silencieux ; « Insérer un tableau AutoCAD » crée un objet TABLE natif dans le DWG. Par défaut (mode « Point cliqué dans AutoCAD »), AutoCAD demande où cliquer le point d’insertion (GetPoint) avant de créer le tableau ; le mode « Coordonnées X/Y » utilise plutôt le coin saisi. Le tableau comporte une ligne de titre fusionnée, une ligne d’en-têtes de colonnes (N°, Repère, X, Y, Z, Calque A, Calque B) puis les données. Renseignez le calque, le titre, les hauteurs de texte/ligne et la largeur de colonnes. Testez d’abord en Dry-run : aucune écriture ni invite réelle n’est envoyée.',
      },
    ],
    tip: 'Vérifiez que le bloc poteau existe dans le DWG (ou choisissez une définition disponible) et que le plugin Bridge C# déployé inclut la création d’objets TABLE natifs. Les axes doivent se croiser réellement dans les limites de leurs segments : un prolongement de ligne sans intersection géométrique ne produit pas de point.',
    action: { label: 'Ouvrir le menu Templates', id: 'open-templates' },
  },
  {
    id: 'canvas-selection',
    title: 'Sélection multiple sur le canvas (Window / Crossing)',
    category: 'Sélection',
    summary: 'Sélectionnez, déplacez ou dupliquez plusieurs nœuds rapidement grâce au marquee Window/Crossing, au clic additif et aux actions groupées.',
    readTime: '2 min',
    keywords: ['canvas', 'selection', 'multiple', 'window', 'crossing', 'fenetre', 'capture', 'marquee', 'lasso', 'glisser', 'shift', 'deplacer', 'dupliquer', 'groupe', 'ctrl+a', 'ctrl+d', 'supprimer'],
    steps: [
      {
        title: 'Marquee Window (inclus) vs Crossing (touché)',
        body: 'Faites glisser un rectangle dans une zone vide du canvas : de gauche à droite, le mode WINDOW sélectionne uniquement les nœuds entièrement inclus ; de droite à gauche, le mode CROSSING sélectionne tous les nœuds touchés. Le badge pendant le glisser indique le mode et le nombre de nœuds sélectionnés.',
      },
      {
        title: 'Ajouter ou retirer des nœuds de la sélection',
        body: 'Maintenez Maj (Shift) pendant un clic sur un nœud ou pendant un marquee pour ajouter/cumuler la sélection. Un clic simple sur un nœud remplace la sélection ; un clic dans le vide la vide.',
      },
      {
        title: 'Déplacer, dupliquer ou supprimer le groupe',
        body: 'Faites glisser l’un des nœuds sélectionnés pour déplacer tout le groupe (avec aimantation de la grille, Alt pour désactiver localement le snap). Utilisez Ctrl+D pour dupliquer la sélection, Suppr pour la supprimer, Ctrl+A pour tout sélectionner, et Ctrl+Z / Ctrl+Y pour annuler ou rétablir.',
      },
      {
        title: 'Sélectionner un lien ou un nœud unique',
        body: 'Cliquez sur un nœud pour l’éditer dans l’inspecteur, ou sur un lien pour l’inspecter. Les raccourcis F9 (point d’arrêt), F10 (pas à pas) et Ctrl+Entrée (exécuter) agissent sur le nœud ou le graphe courant.',
      },
    ],
    tip: 'Le mode Crossing (droite → gauche) est le plus rapide pour englober une chaîne de nœuds ; le mode Window (gauche → droite) évite de sélectionner par erreur les nœuds qui débordent du cadre.',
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
    actionHint: 'Clic : ouvrir le diagnostic',
    description: 'Terminé avec un avertissement ou un succès incomplet (filtre vide, export Excel vide, fichier absent du dossier demandé, résultat simulé en mode réel, rollback géré). Le clic ouvre l’onglet Diagnostic.',
  },
  {
    key: 'error',
    label: 'ERR.',
    actionHint: 'Clic : ouvrir le diagnostic',
    description: 'Une erreur a interrompu le nœud. Le clic sélectionne le nœud et ouvre l’onglet Diagnostic avec les causes classées, les preuves, l’enquête guidée et les actions correctives.',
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
        id: 'twin',
        selector: '[data-tour="header-twin"]',
        title: 'Pré-vol & jumeau numérique',
        body: 'Capturez un instantané immuable du dessin, simulez le workflow hors-ligne et vérifiez modifications prévues, conflits et risque avant d’écrire dans le DWG.',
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
  {
    id: 'smart',
    title: 'Intelligence locale : jumeau, diagnostic & Miner',
    summary: 'Découvrez les nouveaux outils qui rendent l’atelier plus sûr et plus intelligent : pré-vol prédictif, diagnostic guidé, Workflow Miner et studios enrichis.',
    duration: '1 min',
    steps: [
      {
        id: 'preflight',
        selector: '[data-tour="header-twin"]',
        title: 'Pré-vol prédictif (jumeau numérique)',
        body: 'Cliquez sur Pré-vol pour capturer un instantané du dessin et simuler le workflow hors-ligne. Le rapport affiche risque, modifications prévues et conflits, avec accès direct au nœud concerné.',
        placement: 'bottom',
      },
      {
        id: 'bottom-tabs',
        selector: '[data-tour="bottom-tabs"]',
        title: 'Diagnostic, Jumeau & Suggestions',
        body: 'Le panneau inférieur regroupe Diagnostic (causes, preuves, enquête guidée), Jumeau / Pré-vol et Workflow Miner (suggestions apprises localement sur vos 80 dernières exécutions). Un échec ou faux succès ouvre automatiquement le Diagnostic.',
        placement: 'top',
      },
      {
        id: 'studios',
        selector: '[data-tour="rail-studios"]',
        title: 'Studios QA/QC, Blocs & Sélection',
        body: 'Le rail gauche ouvre les 9 Studios : QA/QC avec réparation guidée, règles métier en français et rapports narratifs/Excel enrichi ; Blocs avec Batch Rename et journal traçable ; Sélection, Calques, Géométrie et plus.',
        placement: 'right',
      },
      {
        id: 'help',
        selector: '[data-tour="help-btn"]',
        title: 'Centre d’aide enrichi (F1)',
        body: 'Retrouvez les guides complets (Workflow Miner, jumeau, diagnostic, QA intelligente, renommage, sélection canvas), le testeur de jokers, les statuts/sync, les dépannages et les visites guidées.',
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
    cause: 'L’option rollbackOnError ou une étape Garde min/max a annulé l’ensemble du lot de façon atomique après l’échec d’un élément.',
    checks: [
      'Cliquez sur le badge ERR. : l’onglet Diagnostic s’ouvre avec les causes probables et les preuves (étape et item en échec).',
      'Dans l’éditeur de séquence, lisez la ligne de résultat par étape (entrée, sortie, statut, détail ms) pour identifier l’étape fautive.',
      'Corrigez l’élément, le motif ou la borne de garde, puis relancez le nœud ou le graphe.',
    ],
    action: { label: 'Ouvrir l’onglet Diagnostic', id: 'open-diagnostic' },
  },
  {
    id: 'xlsx-false-success',
    symptom: 'L’export Excel paraît réussir mais aucun fichier n’est créé ou le classeur est vide',
    cause: 'Faux succès détecté par le diagnostic : erreur serveur XLSX, téléchargement bloqué par le navigateur, pop-up bloquée ou sélection/entrée invalide.',
    checks: [
      'Ouvrez l’onglet Diagnostic : l’incident « succès incomplet » apparaît avec les hypothèses classées et les faits techniques (entrées, chemin, mode).',
      'Répondez à l’enquête guidée (sélection non vide, serveur XLSX disponible, téléchargement autorisé, pop-up autorisée) pour éliminer les causes.',
      'Vérifiez que la sélection reliée au nœud Excel contient au moins une entité et que le backend Flask répond, puis relancez l’export.',
    ],
    action: { label: 'Ouvrir l’onglet Diagnostic', id: 'open-diagnostic' },
  },
  {
    id: 'miner-no-suggestions',
    symptom: 'L’onglet Suggestions est vide ou ne propose que des modèles intégrés',
    cause: 'L’historique local est vide ou insuffisant, ou aucun nœud de contexte n’est sélectionné.',
    checks: [
      'Exécutez plusieurs fois (2 à 3) les workflows concernés : chaque exécution est apprise localement, jusqu’à 80 observations.',
      'Sélectionnez un nœud sur le canvas avant d’ouvrir Suggestions pour cibler le nœud suivant, les briques et les chaînes.',
      'Vérifiez le compteur d’exécutions apprises et les nombres de liaisons/briques/séquences en haut du panneau. Le bouton « Effacer l’apprentissage » remet uniquement cet historique à zéro.',
    ],
    action: { label: 'Ouvrir Workflow Miner (Suggestions)', id: 'open-miner' },
  },
  {
    id: 'twin-conflicts',
    symptom: 'Le pré-vol signale un risque élevé, des conflits ou un instantané obsolète',
    cause: 'Le workflow simulé modifie ou supprime des entités sensibles, ou le graphe/dessin a changé depuis la capture du jumeau.',
    checks: [
      'Filtrez les conflits et cliquez sur « Nœud » pour sélectionner et mettre en évidence le nœud responsable.',
      'Corrigez ses paramètres ou son câblage, puis relancez « Analyser le jumeau » après toute modification (badge « instantané modifié depuis »).',
      'Testez en DRY-RUN et vérifiez les compteurs ajoutées/modifiées/supprimées avant de passer en écriture réelle.',
    ],
    action: { label: 'Ouvrir l’onglet Jumeau / Pré-vol', id: 'open-twin' },
  },
  {
    id: 'qa-rule-or-repair',
    symptom: 'Une règle métier en français est refusée ou la réparation guidée ne corrige rien en LIVE',
    cause: 'La phrase ne correspond à aucune des 8 familles reconnues, ou le mode Dry-Run empêche l’écriture dans AutoCAD.',
    checks: [
      'Utilisez les exemples affichés (hauteur de texte, calque interdit, attribut MARK, calque obligatoire) et lisez l’aperçu d’interprétation avant d’ajouter la règle.',
      'En LIVE, activez ÉCRITURE DWG (le Dry-Run est signalé sous les boutons de réparation) pour appliquer réellement la correction.',
      'Pour les anomalies non automatisées, utilisez « Prendre acte (manuel) » : la preuve avant/après et l’action sont tracées dans l’historique.',
    ],
    action: { label: 'Ouvrir QA/QC Studio', id: 'open-qa-studio' },
  },
  {
    id: 'block-rename-collision',
    symptom: 'Le Batch Rename signale des collisions ou refuse d’appliquer le lot',
    cause: 'Plusieurs blocs produisent le même nouveau nom, un nom est invalide/protégé, ou le mode Dry-Run est actif en LIVE.',
    checks: [
      'Lisez le tableau d’aperçu : chaque ligne indique Valide, Inchangé ou l’erreur (collision, nom interdit, bloc protégé).',
      'Activez la numérotation « En cas de collision » ou corrigez manuellement les nouveaux noms, puis réinitialisez les éditions manuelles si besoin.',
      'En LIVE avec Dry-Run, activez ÉCRITURE DWG pour effectuer le renommage atomique réel ; exportez le Journal en CSV pour vérifier ce qui a été appliqué.',
    ],
    action: { label: 'Ouvrir Block Manager (Studio Blocs)', id: 'open-blocks-studio' },
  },
  {
    id: 'bridge-multi-session',
    symptom: 'Plusieurs AutoCAD sont ouverts ou le Studio n’agit pas sur le bon DWG',
    cause: 'Plusieurs sessions/instances sont détectées, une session n’a pas lancé le plugin, ou le document actif n’est pas celui attendu.',
    checks: [
      'Ouvrez « Sessions & DWG » ou le Centre AutoCAD : les sessions Bridge actives, les processus non pontés et les DWG ouverts y sont listés.',
      'Sélectionnez la session ou le fichier DWG cible pour basculer AutoCAD et le Studio sur ce document (le document actif est affiché dans l’en-tête).',
      'Relancez « Ping HTTP réel » ou les tests réels : le Bridge explore automatiquement la plage de ports pour retrouver l’instance active.',
    ],
    action: { label: 'Ouvrir le Connecteur AutoCAD', id: 'open-connector' },
  },
];
