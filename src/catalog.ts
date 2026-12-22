import { PRIMARY_DXF_TYPES } from './cadEntities';

export type DataType =
  | 'Boolean' | 'Integer' | 'Float' | 'String' | 'List' | 'Dictionary' | 'Point3D' | 'Point2D' | 'Vector'
  | 'Geometry' | 'CadEntity' | 'CadEntityCollection' | 'SelectionSet' | 'CadHandle' | 'CadLayer'
  | 'CadBlock' | 'CadDocument' | 'DataTable' | 'ExcelWorkbook' | 'FilePath' | 'JSON' | 'Null' | 'Any';

export const TYPE_COLORS: Record<string, string> = {
  Boolean: '#f472b6', Integer: '#fbbf24', Float: '#fbbf24', String: '#34d399', List: '#a78bfa',
  Dictionary: '#818cf8', Point3D: '#38bdf8', Point2D: '#38bdf8', Vector: '#38bdf8', Geometry: '#c084fc',
  CadEntity: '#fb923c', CadEntityCollection: '#fb923c', SelectionSet: '#22d3ee', CadHandle: '#f87171',
  CadLayer: '#a3e635', CadBlock: '#f472b6', CadDocument: '#f87171', DataTable: '#4ade80',
  ExcelWorkbook: '#4ade80', FilePath: '#94a3b8', JSON: '#94a3b8', Null: '#64748b', Any: '#e2e8f0',
};

export type ParamValue = string | number | boolean;
export interface PortDef { name: string; type: DataType; def?: ParamValue; required?: boolean; desc?: string }
export interface ParamValidatorDef {
  required?: boolean;
  min?: number;
  max?: number;
  exclusiveMin?: number;
  exclusiveMax?: number;
  integer?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  patternMessage?: string;
}
export interface ParamDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'bool' | 'textarea' | 'block' | 'layer' | 'color' | 'etype' | 'layerList' | 'etypeList' | 'mark';
  def: ParamValue;
  options?: string[];
  validator?: ParamValidatorDef;
}
export interface NodeVariantDef {
  id: string;
  label: string;
  description?: string;
  overrides: Record<string, ParamValue>;
}
export interface NodeDef {
  id: string; code: string; name: string; cat: string; desc: string;
  ins: PortDef[]; outs: PortDef[]; params?: ParamDef[]; variants?: NodeVariantDef[]; destructive?: boolean; engine: 'AutoCAD' | 'Python' | 'C#' | 'Excel' | 'Core';
}

export const CATEGORIES: { id: string; label: string; color: string }[] = [
  { id: 'document', label: 'Document & Session', color: '#f87171' },
  { id: 'selection', label: 'Selection Studio', color: '#22d3ee' },
  { id: 'reader', label: 'Lecteur d’entités', color: '#38bdf8' },
  { id: 'geometry', label: 'Géométrie', color: '#c084fc' },
  { id: 'creation', label: 'Création', color: '#34d399' },
  { id: 'modification', label: 'Modification', color: '#fbbf24' },
  { id: 'layer', label: 'Layer Manager', color: '#a3e635' },
  { id: 'block', label: 'Block Manager', color: '#f472b6' },
  { id: 'annotation', label: 'Annotation', color: '#fde047' },
  { id: 'pipeline', label: 'Pipelines & Auxiliaires', color: '#2dd4bf' },
  { id: 'core', label: 'Core · Listes & Maths', color: '#94a3b8' },
  { id: 'python', label: 'Python Studio', color: '#60a5fa' },
  { id: 'csharp', label: 'C# / .NET Studio', color: '#a78bfa' },
  { id: 'excel', label: 'Excel Studio', color: '#4ade80' },
  { id: 'qaqc', label: 'QA/QC & Nettoyage', color: '#fb7185' },
  { id: 'file', label: 'Fichiers & Batch', color: '#94a3b8' },
];
export const catColor = (id: string) => CATEGORIES.find(c => c.id === id)?.color || '#94a3b8';
export const catLabel = (id: string) => CATEGORIES.find(c => c.id === id)?.label || id;

const P = (name: string, type: DataType, def?: ParamValue, required?: boolean, desc?: string): PortDef => (
  desc ? { name, type, def, required, desc } : { name, type, def, required }
);
const par = (key: string, label: string, type: ParamDef['type'], def: ParamValue, options?: string[], validator?: ParamValidatorDef): ParamDef => {
  const p: ParamDef = { key, label, type, def, options };
  if (validator) p.validator = validator;
  return p;
};
const V = (id: string, label: string, overrides: Record<string, ParamValue>, description?: string): NodeVariantDef => (
  description ? { id, label, description, overrides } : { id, label, overrides }
);

export const NODE_CATALOG: NodeDef[] = [
  // DOCUMENT
  { id: 'doc.active', code: 'Document.Active', name: 'Document actif', cat: 'document', engine: 'AutoCAD', desc: 'Récupère le DWG actif via le connecteur AutoCAD (handle + identité document, jamais d’ObjectId persistant).', ins: [], outs: [P('document', 'CadDocument', undefined, undefined, 'Référence du document DWG actif, point de départ des nœuds AutoCAD.')] },
  { id: 'doc.list', code: 'Document.OpenDocuments', name: 'Documents ouverts', cat: 'document', engine: 'AutoCAD', desc: 'Liste tous les DWG ouverts dans la session AutoCAD.', ins: [], outs: [P('documents', 'List')] },
  { id: 'doc.info', code: 'Document.Information', name: 'Informations DWG', cat: 'document', engine: 'AutoCAD', desc: 'Nom, chemin, unités, limites, espace actif, variables système.', ins: [P('document', 'CadDocument')], outs: [P('info', 'Dictionary')] },
  { id: 'doc.units', code: 'Document.Units', name: 'Unités du dessin', cat: 'document', engine: 'AutoCAD', desc: 'Unité INSUNITS du document actif (mm, m, inch…).', ins: [P('document', 'CadDocument')], outs: [P('units', 'String')] },
  { id: 'doc.extents', code: 'Document.Extents', name: 'Limites du dessin', cat: 'document', engine: 'AutoCAD', desc: 'EXTMIN / EXTMAX du document.', ins: [P('document', 'CadDocument')], outs: [P('min', 'Point3D'), P('max', 'Point3D')] },
  { id: 'doc.layout', code: 'Document.ActiveLayout', name: 'Layout actif', cat: 'document', engine: 'AutoCAD', desc: 'Layout courant (Model / Présentation).', ins: [P('document', 'CadDocument')], outs: [P('layout', 'String')] },
  { id: 'doc.switch', code: 'Document.SwitchActive', name: 'Rendre actif', cat: 'document', engine: 'AutoCAD', desc: 'Bascule le document actif vers la référence fournie.', ins: [P('document', 'CadDocument')], outs: [P('document', 'CadDocument')] },
  { id: 'doc.open', code: 'File.OpenDWG', name: 'Ouvrir un DWG', cat: 'file', engine: 'AutoCAD', desc: 'Ouvre un fichier DWG (jamais d’écrasement silencieux).', ins: [P('path', 'FilePath', 'C:\\Plans\\PLAN_R+2.dwg')], outs: [P('document', 'CadDocument')] },
  { id: 'doc.regen', code: 'Document.Regenerate', name: 'Régénérer', cat: 'document', engine: 'AutoCAD', desc: 'REGEN du document actif.', ins: [P('document', 'CadDocument')], outs: [P('status', 'String')] },
  // SELECTION
  { id: 'sel.all', code: 'Selection.All', name: 'Tout sélectionner', cat: 'selection', engine: 'AutoCAD', desc: 'Toutes les entités de l’espace modèle.', ins: [P('document', 'CadDocument')], outs: [P('selection', 'SelectionSet')] },
  { id: 'sel.interactive', code: 'Selection.Interactive', name: 'Sélection interactive', cat: 'selection', engine: 'AutoCAD', desc: 'Lance une vraie invite de sélection dans AutoCAD : clic, fenêtre, capture, ALL ou mode « Tout le dessin (ALL automatique) » (aucune sélection globale forcée).', ins: [P('document', 'CadDocument')], outs: [
    P('selection', 'SelectionSet', undefined, undefined, 'Entités choisies dans AutoCAD (clic, fenêtre, capture ou ALL).'),
    P('status', 'String', undefined, undefined, 'Message de confirmation ou d’annulation de la sélection.'),
  ], params: [
    par('message', 'Invite AutoCAD', 'text', 'Sélectionnez les entités dans AutoCAD :', undefined, { required: true, minLength: 1, maxLength: 300 }),
    par('selectionMode', 'Mode de sélection', 'select', 'Interactif AutoCAD (clic, fenêtre, capture, ALL)', ['Interactif AutoCAD (clic, fenêtre, capture, ALL)', 'Tout le dessin (ALL automatique)'], { required: true }),
  ], variants: [
    V('interactive', 'Sélection interactive AutoCAD', { message: 'Sélectionnez les entités dans AutoCAD :', selectionMode: 'Interactif AutoCAD (clic, fenêtre, capture, ALL)' }, 'L’utilisateur clique, trace une fenêtre ou répond ALL dans AutoCAD.'),
    V('all', 'Tout le dessin (ALL automatique)', { selectionMode: 'Tout le dessin (ALL automatique)' }, 'Sélectionne automatiquement toutes les entités de l’espace modèle.'),
  ] },
  { id: 'sel.window', code: 'Selection.Window', name: 'Sélection fenêtre', cat: 'selection', engine: 'AutoCAD', desc: 'Entités entièrement dans la fenêtre X/Y définie.', ins: [P('document', 'CadDocument'), P('xMin', 'Float', 0), P('xMax', 'Float', 600), P('yMin', 'Float', 0), P('yMax', 'Float', 400)], outs: [P('selection', 'SelectionSet')] },
  { id: 'sel.crossing', code: 'Selection.Crossing', name: 'Sélection crossing', cat: 'selection', engine: 'AutoCAD', desc: 'Entités traversant la boîte de sélection.', ins: [P('document', 'CadDocument'), P('xMin', 'Float', 100), P('xMax', 'Float', 500), P('yMin', 'Float', 50), P('yMax', 'Float', 350)], outs: [P('selection', 'SelectionSet')] },
  { id: 'sel.byLayer', code: 'Selection.ByLayer', name: 'Par calque', cat: 'selection', engine: 'AutoCAD', desc: 'Filtre par calque réel, saisie libre ou motif joker (ex. PT-*, *-STRUCT, *n*, A, B).', ins: [P('document', 'CadDocument')], outs: [P('selection', 'SelectionSet')], params: [par('layer', 'Calque / motif (* ?)', 'layerList', 'STRUCTURE', ['STRUCTURE', 'ARCHI', 'PLOMBERIE', 'ELECTRICITE', 'PT-STRUCT', '0', 'DEFPOINTS'])] },
  { id: 'sel.byType', code: 'Selection.ByType', name: 'Par type d’entité', cat: 'selection', engine: 'AutoCAD', desc: 'LINE, INSERT, TEXT, *POLY*, etc. — liste du DWG, saisie libre ou joker.', ins: [P('document', 'CadDocument')], outs: [P('selection', 'SelectionSet')], params: [par('etype', 'Type DXF / motif (* ?)', 'etypeList', 'INSERT', PRIMARY_DXF_TYPES)] },
  { id: 'sel.byBlock', code: 'Selection.ByBlockName', name: 'Par nom de bloc', cat: 'selection', engine: 'AutoCAD', desc: 'Liste des blocs du DWG, préfixe ou motif joker (ex. PT-*, *-A1, *n*).', ins: [P('document', 'CadDocument')], outs: [P('selection', 'SelectionSet')], params: [par('prefix', 'Nom / préfixe / motif (* ?)', 'block', 'PT-')] },
  { id: 'sel.byHandle', code: 'Selection.ByHandle', name: 'Par Handle', cat: 'selection', engine: 'AutoCAD', desc: 'Référence persistante inter-sessions (pas d’ObjectId).', ins: [P('handle', 'CadHandle', '2A1F')], outs: [P('selection', 'SelectionSet')] },
  { id: 'sel.advanced', code: 'Selection.FilterBuilder', name: 'Filtre avancé (AND/OR)', cat: 'selection', engine: 'AutoCAD', desc: 'Constructeur visuel : calque, type, bloc, attribut MARK, coordonnées X/Y/Z combinés en AND/OR (jokers * ? supportés).', ins: [P('document', 'CadDocument')], outs: [P('selection', 'SelectionSet'), P('explanation', 'String')], params: [
    par('logic', 'Logique', 'select', 'AND', ['AND', 'OR']),
    par('layer', 'Calque / motif (* ?)', 'layerList', ''), par('etype', 'Type DXF / motif (* ?)', 'etypeList', ''), par('blockPrefix', 'Bloc / motif (* ?)', 'block', 'PT-'),
    par('markContains', 'MARK contient / motif (* ?)', 'mark', 'PT'), par('xMin', 'X ≥', 'number', 100), par('xMax', 'X ≤', 'number', 500), par('zMin', 'Z >', 'number', 0)] },
  { id: 'sel.previous', code: 'Selection.Previous', name: 'Sélection précédente', cat: 'selection', engine: 'AutoCAD', desc: 'Ensemble PPrevious de la session.', ins: [P('document', 'CadDocument')], outs: [P('selection', 'SelectionSet')] },
  // READER
  { id: 'read.property', code: 'Entity.GetProperty', name: 'Lire une propriété', cat: 'reader', engine: 'AutoCAD', desc: 'Handle, calque, centre, longueur, surface, texte, bloc… depuis des DTO sérialisables.', ins: [P('entities', 'CadEntityCollection')], outs: [P('values', 'List')], params: [par('property', 'Propriété', 'select', 'Center', ['Handle', 'Layer', 'Type', 'Center', 'Length', 'Area', 'Text', 'BlockName', 'Mark', 'Color', 'LineType'])] },
  { id: 'read.handle', code: 'Entity.Handle', name: 'Handles', cat: 'reader', engine: 'AutoCAD', desc: 'Handle hexadécimal de chaque entité.', ins: [P('entities', 'CadEntityCollection')], outs: [P('handles', 'List')] },
  { id: 'read.bbox', code: 'Entity.BoundingBox', name: 'Boîte englobante', cat: 'reader', engine: 'AutoCAD', desc: 'Min/Max de la boîte englobante.', ins: [P('entities', 'CadEntityCollection')], outs: [P('min', 'Point3D'), P('max', 'Point3D')] },
  { id: 'read.geometry', code: 'Entity.Geometry', name: 'Géométrie (DTO)', cat: 'reader', engine: 'AutoCAD', desc: 'Géométrie convertie en DTO — jamais d’objet live AutoCAD vers Python.', ins: [P('entity', 'CadEntity')], outs: [P('geometry', 'Geometry')] },
  { id: 'read.attributes', code: 'Block.GetAttributes', name: 'Attributs de bloc', cat: 'reader', engine: 'AutoCAD', desc: 'MARK, TYPE, NIVEAU… (clé/valeur).', ins: [P('entities', 'CadEntityCollection')], outs: [P('attributes', 'List')] },
  { id: 'read.text', code: 'Annotation.GetText', name: 'Contenu texte', cat: 'reader', engine: 'AutoCAD', desc: 'TEXT / MTEXT / attributs texte.', ins: [P('entities', 'CadEntityCollection')], outs: [P('texts', 'List')] },
  // GEOMETRY
  { id: 'geo.point', code: 'Geometry.Point3D', name: 'Point 3D', cat: 'geometry', engine: 'Core', desc: 'Crée un Point3D (X, Y, Z).', ins: [P('x', 'Float', 250), P('y', 'Float', 180), P('z', 'Float', 0)], outs: [P('point', 'Point3D')] },
  { id: 'geo.distance', code: 'Geometry.Distance', name: 'Distance', cat: 'geometry', engine: 'Core', desc: 'Distance euclidienne entre deux points.', ins: [P('a', 'Point3D'), P('b', 'Point3D')], outs: [P('distance', 'Float')] },
  { id: 'geo.angle', code: 'Geometry.Angle', name: 'Angle', cat: 'geometry', engine: 'Core', desc: 'Angle entre deux points (degrés).', ins: [P('a', 'Point3D'), P('b', 'Point3D')], outs: [P('angle', 'Float')] },
  { id: 'geo.centroid', code: 'Geometry.Centroid', name: 'Centroïde', cat: 'geometry', engine: 'Core', desc: 'Centre de masse d’un ensemble.', ins: [P('entities', 'CadEntityCollection')], outs: [P('centroid', 'Point3D')] },
  { id: 'geo.area', code: 'Geometry.Area', name: 'Surface totale', cat: 'geometry', engine: 'Core', desc: 'Somme des surfaces des entités fermées.', ins: [P('entities', 'CadEntityCollection')], outs: [P('area', 'Float')] },
  { id: 'geo.length', code: 'Geometry.Length', name: 'Longueur totale', cat: 'geometry', engine: 'Core', desc: 'Somme des longueurs (linéique).', ins: [P('entities', 'CadEntityCollection')], outs: [P('length', 'Float')] },
  { id: 'geo.offset', code: 'Geometry.Offset', name: 'Offset', cat: 'geometry', engine: 'Core', desc: 'Décalage géométrique avec tolérance.', ins: [P('entities', 'CadEntityCollection'), P('distance', 'Float', 50)], outs: [P('geometry', 'List')] },
  { id: 'geo.transform', code: 'Geometry.Transform', name: 'Transformer', cat: 'geometry', engine: 'Core', desc: 'Translation / rotation / échelle sur géométrie DTO.', ins: [P('entities', 'CadEntityCollection'), P('dx', 'Float', 100), P('dy', 'Float', 0)], outs: [P('geometry', 'List')] },
  { id: 'geo.closest', code: 'Geometry.ClosestPoint', name: 'Point le plus proche', cat: 'geometry', engine: 'Core', desc: 'Projette un point sur l’ensemble.', ins: [P('point', 'Point3D'), P('entities', 'CadEntityCollection')], outs: [P('point', 'Point3D')] },
  { id: 'geo.divide', code: 'Geometry.DivideSegment', name: 'Diviser un segment (pas fixe)', cat: 'geometry', engine: 'Core', desc: 'Calepinage / implantation : un point tous les N unités entre deux points (le point final est ajouté si un reste existe). Unité = unité du dessin. Pour une polyligne multi-sommets, utilisez « Sommets de polyligne ».', ins: [P('start', 'Point3D'), P('end', 'Point3D'), P('step', 'Float', 5)], outs: [P('points', 'List'), P('count', 'Integer'), P('labels', 'List')], params: [par('prefix', 'Préfixe des repères', 'text', 'PT-'), par('firstNumber', 'Numéro de départ', 'number', 1), par('includeEnd', 'Inclure le point final', 'bool', true)] },
  { id: 'geo.polylineVertices', code: 'Geometry.PolylineVertices', name: 'Sommets / intersections d’axes', cat: 'geometry', engine: 'Core', desc: 'Extrait des points cibles depuis les lignes et/ou polylignes sélectionnées : sommets/extrémités (tous, début et fin, début seul ou fin seule), intersections entre axes (arcs de polyligne inclus), ou les deux. Filtrage calque et tolérance configurables. À coupler avec « Insérer un bloc aux sommets ».', ins: [P('entities', 'CadEntityCollection', undefined, undefined, 'Lignes et/ou polylignes sélectionnées dans AutoCAD.')], outs: [
    P('points', 'List', undefined, undefined, 'Points cibles uniques prêts pour l’insertion de blocs.'),
    P('details', 'List', undefined, undefined, 'Métadonnées parallèles à points (orientation V/H/D, extrémité début/fin/sommet) pour libellés et rotation par axe.'),
    P('count', 'Integer', undefined, undefined, 'Nombre de points extraits.'),
    P('polylines', 'Integer', undefined, undefined, 'Nombre de polylignes prises en compte.'),
    P('lines', 'Integer', undefined, undefined, 'Nombre de lignes prises en compte.'),
    P('intersections', 'List', undefined, undefined, 'Intersections détectées (mode intersections ou mixte).'),
    P('skipped', 'Integer', undefined, undefined, 'Entités ignorées (hors types ou filtre calque).'),
  ], params: [
    par('sourceTypes', 'Entités sources', 'select', 'Lignes + polylignes', ['Lignes + polylignes', 'Lignes uniquement', 'Polylignes uniquement'], { required: true }),
    par('pointMode', 'Points à extraire', 'select', 'Sommets / extrémités', ['Sommets / extrémités', 'Intersections', 'Sommets / extrémités + intersections'], { required: true }),
    par('sideMode', 'Extrémités (sommets)', 'select', 'Tous les sommets', ['Tous les sommets', 'Début et fin uniquement', 'Début uniquement', 'Fin uniquement'], { required: true }),
    par('layerFilter', 'Calque(s) / motif (* ?)', 'text', '', undefined, { maxLength: 200 }),
    par('tolerance', 'Tolérance des intersections (unités du dessin)', 'number', 0.001, undefined, { required: true, min: 0 }),
  ], variants: [
    V('axes-intersections', 'Intersections d’axes (arcs inclus)', { sourceTypes: 'Lignes + polylignes', pointMode: 'Intersections', tolerance: 0.001 }, 'Points aux croisements entre lignes, polylignes et arcs.'),
    V('endpoints', 'Extrémités début + fin', { sourceTypes: 'Lignes + polylignes', pointMode: 'Sommets / extrémités', sideMode: 'Début et fin uniquement' }, 'Uniquement les deux extrémités de chaque ligne/polyligne.'),
    V('mixed', 'Sommets + intersections', { sourceTypes: 'Lignes + polylignes', pointMode: 'Sommets / extrémités + intersections', sideMode: 'Tous les sommets' }, 'Tous les sommets/extrémités et tous les croisements.'),
  ] },
  { id: 'geo.lineIntersections', code: 'Geometry.LineIntersections', name: 'Intersections d’axes', cat: 'geometry', engine: 'Core', desc: 'Détecte toutes les intersections entre les lignes, polylignes et arcs de polyligne sélectionnés (axes poteaux, trame…), avec filtrage optionnel par calque/type, fusion paramétrable des croisements multiples et tableau de coordonnées prêt pour Excel ou tableau AutoCAD.', ins: [P('entities', 'CadEntityCollection', undefined, undefined, 'Lignes, polylignes et arcs servant d’axes à analyser.')], outs: [
    P('points', 'List', undefined, undefined, 'Points d’intersection uniques, prêts pour l’insertion de blocs.'),
    P('count', 'Integer', undefined, undefined, 'Nombre total d’intersections détectées.'),
    P('table', 'DataTable', undefined, undefined, 'Tableau de coordonnées prêt pour Excel ou tableau AutoCAD.'),
    P('entities', 'CadEntityCollection', undefined, undefined, 'Entités d’axe analysées, conservées pour la suite du flux.'),
    P('skipped', 'Integer', undefined, undefined, 'Entités ignorées (non géométriques ou hors filtre).'),
  ], params: [
    par('layerFilter', 'Calque(s) / motif (* ?)', 'text', '', undefined, { maxLength: 200 }),
    par('types', 'Types analysés', 'select', 'Lignes + polylignes', ['Lignes + polylignes', 'Lignes uniquement', 'Polylignes uniquement'], { required: true }),
    par('tolerance', 'Tolérance de fusion (unités du dessin)', 'number', 0.001, undefined, { required: true, min: 0 }),
    par('decimals', 'Décimales des coordonnées', 'number', 3, undefined, { required: true, integer: true, min: 0, max: 8 }),
    par('prefix', 'Préfixe des repères', 'text', 'POT-', undefined, { maxLength: 24 }),
    par('markerLayer', 'Calque des repères', 'text', 'AXES-POTEAUX', undefined, { maxLength: 100 }),
  ], variants: [
    V('axes-poteaux', 'Axes poteaux — POT- / tolérance 0,001', { layerFilter: '', types: 'Lignes + polylignes', tolerance: 0.001, decimals: 3, prefix: 'POT-', markerLayer: 'AXES-POTEAUX' }, 'Réglage de référence pour l’implantation de poteaux.'),
    V('precision', 'Précision maximale (tolérance 0,0001)', { tolerance: 0.0001, decimals: 4, prefix: 'POT-', markerLayer: 'AXES-POTEAUX' }, 'Fusion fine des croisements et 4 décimales.'),
    V('large', 'Tolérance large (0,05 / 2 décimales)', { tolerance: 0.05, decimals: 2, prefix: 'POT-', markerLayer: 'AXES-POTEAUX' }, 'Pour des plans approximatifs ou des croisements multiples.'),
  ] },
  // CREATION
  { id: 'create.line', code: 'Entity.CreateLine', name: 'Créer une ligne', cat: 'creation', engine: 'AutoCAD', desc: 'Transaction C# — création dans le DWG actif.', ins: [P('start', 'Point3D'), P('end', 'Point3D'), P('layer', 'CadLayer', 'STRUCTURE')], outs: [P('entity', 'CadEntity')] },
  { id: 'create.polyline', code: 'Entity.CreatePolyline', name: 'Créer une polyligne', cat: 'creation', engine: 'AutoCAD', desc: 'Polyligne 2D fermée ou ouverte.', ins: [P('points', 'List'), P('closed', 'Boolean', true), P('layer', 'CadLayer', 'STRUCTURE')], outs: [P('entity', 'CadEntity')] },
  { id: 'create.circle', code: 'Entity.CreateCircle', name: 'Créer un cercle', cat: 'creation', engine: 'AutoCAD', desc: 'Cercle par centre et rayon.', ins: [P('center', 'Point3D'), P('radius', 'Float', 75)], outs: [P('entity', 'CadEntity')] },
  { id: 'create.text', code: 'Entity.CreateText', name: 'Créer un texte', cat: 'creation', engine: 'AutoCAD', desc: 'TEXT / MTEXT avec style et hauteur.', ins: [P('position', 'Point3D'), P('text', 'String', 'PT-201'), P('height', 'Float', 25)], outs: [P('entity', 'CadEntity')] },
  { id: 'create.blockref', code: 'Entity.InsertBlock', name: 'Insérer un bloc', cat: 'creation', engine: 'AutoCAD', desc: 'INSERT avec attributs initiaux.', ins: [P('block', 'CadBlock', 'PT-A1'), P('position', 'Point3D')], outs: [P('entity', 'CadEntity')] },
  { id: 'create.blocksAtPoints', code: 'Entity.InsertBlockAtPoints', name: 'Insérer un bloc aux sommets', cat: 'creation', engine: 'AutoCAD', desc: 'Insère une référence du bloc choisi à chaque point d’une liste (ex. sommets d’une polyligne ou intersections d’axes) avec l’échelle et la rotation définies. En Dry-run, aperçu sans écriture ; en Live, un INSERT réel par point.', ins: [P('block', 'CadBlock', 'PT-A1', undefined, 'Définition du bloc à insérer (chaque point crée une référence).'), P('points', 'List', undefined, undefined, 'Liste de points cibles (X/Y/Z) où insérer le bloc.'), P('details', 'List', undefined, undefined, 'Métadonnées d’orientation (V/H/D) et d’extrémité fournies par « Sommets / intersections d’axes » : active les libellés et rotations distincts verticaux/horizontaux.'), P('layer', 'CadLayer', 'STRUCTURE', undefined, 'Calque d’insertion des références créées.')], outs: [
    P('entities', 'CadEntityCollection', undefined, undefined, 'Références de blocs créées, prêtes pour l’export ou le tableau.'),
    P('count', 'Integer', undefined, undefined, 'Nombre de blocs effectivement insérés.'),
  ], params: [
    par('scale', 'Échelle du bloc', 'number', 1, undefined, { required: true, exclusiveMin: 0 }),
    par('rotation', 'Rotation du bloc (°)', 'number', 0, undefined, { required: true }),
    par('orientationRotation', 'Rotation selon l’orientation de l’axe', 'select', 'Rotation fixe (paramètre rotation)', ['Rotation fixe (paramètre rotation)', 'Auto : vertical 0° / horizontal 90°', 'Auto : vertical 90° / horizontal 0°'], { required: true }),
    par('sortOrder', 'Ordre de numérotation', 'select', 'Ordre d’extraction', ['Ordre d’extraction', 'Haut → bas, gauche → droite', 'Bas → haut, gauche → droite', 'Haut → bas, droite → gauche', 'Bas → haut, droite → gauche'], { required: true }),
    par('attributeTag', 'Attribut à renseigner (choisi parmi les attributs détectés du bloc)', 'text', '', undefined, { maxLength: 100 }),
    par('numberPrefix', 'Préfixe de numérotation', 'text', 'PT-', undefined, { maxLength: 40 }),
    par('numberSuffix', 'Suffixe de numérotation', 'text', '', undefined, { maxLength: 40 }),
    par('numberStart', 'Numéro de départ', 'number', 1, undefined, { required: true, integer: true }),
    par('numberPadding', 'Chiffres de remplissage (001)', 'number', 3, undefined, { required: true, integer: true, min: 0, max: 10 }),
    par('verticalLabelType', 'Type de libellé — axes verticaux', 'select', 'Alphabétique (lettres)', ['Numérique (chiffres)', 'Alphabétique (lettres)'], { required: true }),
    par('horizontalLabelType', 'Type de libellé — axes horizontaux', 'select', 'Numérique (chiffres)', ['Numérique (chiffres)', 'Alphabétique (lettres)'], { required: true }),
    par('fillMissingAttrs', 'Créer aussi les attributs vides manquants', 'bool', false),
  ], variants: [
    V('unit', 'Échelle 1 · rotation 0°', { scale: 1, rotation: 0 }),
    V('rot90', 'Échelle 1 · rotation 90°', { scale: 1, rotation: 90 }),
    V('half', 'Échelle 0,5 · rotation 0°', { scale: 0.5, rotation: 0 }),
    V('numbered-mark', 'Numérotation automatique MARK (PT-001)', { sortOrder: 'Haut → bas, gauche → droite', attributeTag: 'MARK', numberPrefix: 'PT-', numberSuffix: '', numberStart: 1, numberPadding: 3 }, 'Trie les points et renseigne l’attribut MARK dans l’ordre choisi.'),
    V('axes-labels', 'Axes : vertical lettres / horizontal chiffres + rotation auto', { sortOrder: 'Haut → bas, gauche → droite', attributeTag: 'MARK', numberPrefix: '', numberSuffix: '', numberStart: 1, numberPadding: 0, verticalLabelType: 'Alphabétique (lettres)', horizontalLabelType: 'Numérique (chiffres)', orientationRotation: 'Auto : vertical 0° / horizontal 90°' }, 'Numérote les axes verticaux en A, B, C…, les horizontaux en 1, 2, 3… et tourne le bloc selon l’orientation.'),
  ] },
  { id: 'create.table', code: 'Entity.CreateTable', name: 'Insérer un tableau AutoCAD', cat: 'creation', engine: 'AutoCAD', desc: 'Insère un objet TABLE natif dans AutoCAD à partir d’une DataTable : titre, ligne d’en-têtes de colonnes et données, avec point d’insertion cliqué dans AutoCAD ou coordonnées X/Y. En Dry-run, aperçu sans écriture ; en Live, création réelle du tableau.', ins: [P('table', 'DataTable', undefined, undefined, 'Tableau de données à écrire dans AutoCAD (titre et en-têtes optionnels).')], outs: [
    P('table', 'DataTable', undefined, undefined, 'Tableau transmis/renvoyé avec ses lignes, pour l’étape suivante.'),
    P('rows', 'Integer', undefined, undefined, 'Nombre de lignes écrites dans le tableau.'),
    P('status', 'String', undefined, undefined, 'Résultat de la création du tableau dans AutoCAD.'),
  ], params: [
    par('pointMode', 'Point d’insertion', 'select', 'Point cliqué dans AutoCAD', ['Point cliqué dans AutoCAD', 'Coordonnées X/Y'], { required: true }),
    par('title', 'Titre du tableau', 'text', 'Coordonnées', undefined, { maxLength: 120 }),
    par('x', 'Coin X (mode X/Y ou aperçu)', 'number', 50, undefined, { required: true }),
    par('y', 'Coin Y (mode X/Y ou aperçu)', 'number', 40, undefined, { required: true }),
    par('layer', 'Calque du tableau', 'text', 'AXES-POTEAUX', undefined, { required: true, minLength: 1, maxLength: 100 }),
    par('textHeight', 'Hauteur de texte', 'number', 2.5, undefined, { required: true, exclusiveMin: 0 }),
    par('rowHeight', 'Hauteur de ligne', 'number', 8, undefined, { required: true, exclusiveMin: 0 }),
    par('columnWidth', 'Largeur fixe des colonnes (0 = auto)', 'number', 0, undefined, { required: true, min: 0 }),
    par('includeHeader', 'Inclure les en-têtes de colonnes', 'bool', true),
  ], variants: [
    V('standard', 'Tableau standard (point cliqué)', { pointMode: 'Point cliqué dans AutoCAD', title: 'Coordonnées', x: 50, y: 40, layer: 'AXES-POTEAUX', textHeight: 2.5, rowHeight: 8, columnWidth: 0, includeHeader: true }),
    V('xy', 'Tableau à coordonnées X/Y', { pointMode: 'Coordonnées X/Y', title: 'Coordonnées', x: 50, y: 40, layer: 'AXES-POTEAUX', textHeight: 2.5, rowHeight: 8, columnWidth: 0, includeHeader: true }, 'Insertion sans clic à partir des coordonnées saisies.'),
    V('compact', 'Tableau compact', { pointMode: 'Point cliqué dans AutoCAD', title: 'Coordonnées', layer: 'AXES-POTEAUX', textHeight: 1.8, rowHeight: 6, columnWidth: 0, includeHeader: true }),
  ] },
  { id: 'create.rectangle', code: 'Entity.CreateRectangle', name: 'Créer un rectangle', cat: 'creation', engine: 'AutoCAD', desc: 'Rectangle par coin opposé.', ins: [P('corner1', 'Point3D'), P('corner2', 'Point3D')], outs: [P('entity', 'CadEntity')] },
  // MODIFICATION
  { id: 'mod.move', code: 'Entity.Move', name: 'Déplacer', cat: 'modification', engine: 'AutoCAD', desc: 'Translation vectorielle (transaction).', ins: [P('entities', 'CadEntityCollection'), P('dx', 'Float', 100), P('dy', 'Float', 0)], outs: [P('entities', 'CadEntityCollection')] },
  { id: 'mod.changeLayer', code: 'Entity.ChangeLayer', name: 'Changer de calque', cat: 'modification', engine: 'AutoCAD', desc: 'Affecte un nouveau calque aux entités (liste AutoCAD ou saisie libre).', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'CadEntityCollection')], params: [par('layer', 'Nouveau calque', 'layer', 'STRUCTURE', ['STRUCTURE', 'ARCHI', 'PLOMBERIE', 'ELECTRICITE', 'PT-STRUCT', '0'])] },
  { id: 'mod.rotate', code: 'Entity.Rotate', name: 'Pivoter', cat: 'modification', engine: 'AutoCAD', desc: 'Rotation autour d’un point de base.', ins: [P('entities', 'CadEntityCollection'), P('angle', 'Float', 15)], outs: [P('entities', 'CadEntityCollection')] },
  { id: 'mod.scale', code: 'Entity.Scale', name: 'Mettre à l’échelle', cat: 'modification', engine: 'AutoCAD', desc: 'Facteur d’échelle uniforme.', ins: [P('entities', 'CadEntityCollection'), P('factor', 'Float', 1.5)], outs: [P('entities', 'CadEntityCollection')] },
  { id: 'mod.erase', code: 'Entity.Erase', name: 'Supprimer', cat: 'modification', engine: 'AutoCAD', desc: '⚠ Opération destructive — confirmation explicite requise.', ins: [P('entities', 'CadEntityCollection')], outs: [P('status', 'String')], destructive: true },
  { id: 'mod.copy', code: 'Entity.Copy', name: 'Copier', cat: 'modification', engine: 'AutoCAD', desc: 'Duplique les entités translatées (ajoutez la brique [Ré] Réseau pour copies multiples).', ins: [P('entities', 'CadEntityCollection'), P('dx', 'Float', 0), P('dy', 'Float', 200)], outs: [P('entities', 'CadEntityCollection')] },
  { id: 'mod.mirror', code: 'Entity.Mirror', name: 'Miroir (MIRROR)', cat: 'modification', engine: 'AutoCAD', desc: 'Symétrie par rapport à un axe (ajoutez [Pb] Point de base et [Ef] Effacer source).', ins: [P('entities', 'CadEntityCollection'), P('mirrorX', 'Float', 300), P('mirrorY', 'Float', 200)], outs: [P('entities', 'CadEntityCollection')], params: [par('axis', 'Axe', 'select', 'Vertical (X)', ['Vertical (X)', 'Horizontal (Y)'])] },
  // LAYER
  { id: 'layer.list', code: 'Layer.GetLayers', name: 'Lister les calques', cat: 'layer', engine: 'AutoCAD', desc: 'Tous les calques du document + états.', ins: [P('document', 'CadDocument')], outs: [P('layers', 'List')] },
  { id: 'layer.create', code: 'Layer.Create', name: 'Créer un calque', cat: 'layer', engine: 'AutoCAD', desc: 'Crée un calque avec couleur ACI ou RGB (couleur vraie) et type de ligne.', ins: [P('name', 'String', 'KJL-NOUVEAU')], outs: [P('layer', 'CadLayer')], params: [par('color', 'Couleur du calque (ACI ou RGB)', 'color', 'aci:4')] },
  { id: 'layer.current', code: 'Layer.SetCurrent', name: 'Calque courant', cat: 'layer', engine: 'AutoCAD', desc: 'Définit le calque courant CLAYER.', ins: [P('layer', 'CadLayer', 'STRUCTURE')], outs: [P('status', 'String')] },
  { id: 'layer.audit', code: 'Layer.AuditStandards', name: 'Auditer les standards', cat: 'layer', engine: 'AutoCAD', desc: 'Compare aux profils de standards configurables.', ins: [P('document', 'CadDocument')], outs: [P('issues', 'List')] },
  { id: 'layer.groupBy', code: 'Layer.GroupEntitiesByLayer', name: 'Grouper par calque', cat: 'layer', engine: 'AutoCAD', desc: 'Dictionnaire calque → entités.', ins: [P('entities', 'CadEntityCollection')], outs: [P('groups', 'Dictionary')] },
  // BLOCK
  { id: 'block.list', code: 'Block.ListBlocks', name: 'Lister les blocs', cat: 'block', engine: 'AutoCAD', desc: 'Définitions de blocs du document.', ins: [P('document', 'CadDocument')], outs: [P('blocks', 'List')] },
  { id: 'block.count', code: 'Block.CountByName', name: 'Compter un bloc', cat: 'block', engine: 'AutoCAD', desc: 'Nombre d’INSERT d’un bloc ou d’un motif joker (ex. PT-*, *-A1, *n*).', ins: [P('entities', 'CadEntityCollection')], outs: [P('count', 'Integer')], params: [par('blockName', 'Nom / motif du bloc (* ?)', 'block', 'PT-A1')] },
  { id: 'block.groupBy', code: 'Block.GroupByName', name: 'Grouper par bloc', cat: 'block', engine: 'AutoCAD', desc: 'Comptage par nom de bloc.', ins: [P('entities', 'CadEntityCollection')], outs: [P('groups', 'Dictionary')] },
  { id: 'block.attributes', code: 'Block.ExtractAttributes', name: 'Extraire les attributs', cat: 'block', engine: 'AutoCAD', desc: 'Table MARK / TYPE / NIVEAU de chaque INSERT.', ins: [P('entities', 'CadEntityCollection')], outs: [P('table', 'DataTable')] },
  { id: 'block.unused', code: 'Block.FindUnused', name: 'Blocs inutilisés', cat: 'block', engine: 'AutoCAD', desc: 'Définitions sans référence dans le dessin.', ins: [P('document', 'CadDocument')], outs: [P('blocks', 'List')] },
  { id: 'block.replace', code: 'Block.Replace', name: 'Remplacer un bloc', cat: 'block', engine: 'AutoCAD', desc: '⚠ Remplacement en masse — confirmation requise.', ins: [P('entities', 'CadEntityCollection'), P('newBlock', 'CadBlock', 'PT-A2')], outs: [P('count', 'Integer')], destructive: true },
  { id: 'block.renameSelected', code: 'Block.RenameSelected', name: 'Renommer blocs sélectionnés', cat: 'block', engine: 'AutoCAD', desc: 'Filtre les blocs (INSERT) de la sélection, les trie de haut en bas puis de gauche à droite et attribue un nom séquentiel à l’attribut MARK (créé si absent). Applique aussi échelle, rotation et décalage X/Y autour du point de base du bloc.', ins: [P('entities', 'CadEntityCollection', undefined, undefined, 'Sélection contenant les blocs (INSERT) à renommer ; les autres entités sont ignorées.')], outs: [
    P('table', 'DataTable', undefined, undefined, 'Journal détaillé : handle, ancien/nouveau nom, X/Y, échelle et rotation.'),
    P('count', 'Integer', undefined, undefined, 'Nombre de blocs effectivement renommés.'),
    P('status', 'String', undefined, undefined, 'Résumé texte du renommage et des transformations appliquées.'),
    P('entities', 'CadEntityCollection', undefined, undefined, 'Blocs renommés et transformés, réutilisables ensuite.'),
  ], params: [
    par('prefix', 'Préfixe', 'text', 'BLOC-', undefined, { maxLength: 32 }),
    par('suffix', 'Suffixe', 'text', '', undefined, { maxLength: 32 }),
    par('start', 'N° de départ', 'number', 1, undefined, { required: true, integer: true, min: 0, max: 999999 }),
    par('padding', 'Chiffres (zéro-padding)', 'number', 2, undefined, { required: true, integer: true, min: 1, max: 8 }),
    par('scale', 'Échelle (facteur, 1 = inchangé)', 'number', 1, undefined, { required: true, exclusiveMin: 0 }),
    par('rotation', 'Rotation ajoutée (°)', 'number', 0, undefined, { required: true }),
    par('offsetX', 'Décalage X du point de base', 'number', 0, undefined, { required: true }),
    par('offsetY', 'Décalage Y du point de base', 'number', 0, undefined, { required: true }),
  ], variants: [
    V('standard', 'Nommage standard BLOC-01', { prefix: 'BLOC-', suffix: '', start: 1, padding: 2, scale: 1, rotation: 0, offsetX: 0, offsetY: 0 }, 'Repérage séquentiel sans transformation géométrique.'),
    V('poteaux', 'Repérage poteaux POT-001', { prefix: 'POT-', suffix: '', start: 1, padding: 3, scale: 1, rotation: 0, offsetX: 0, offsetY: 0 }),
    V('transforms', 'Nommage + échelle 2 / rotation 90°', { prefix: 'BLOC-', suffix: '', start: 1, padding: 2, scale: 2, rotation: 90, offsetX: 0, offsetY: 0 }, 'Exemple de transformation appliquée autour du point de base.'),
  ] },
  { id: 'block.gridTagging', code: 'Block.GridTagging', name: 'Renumérotation & Étiquetage des Axes', cat: 'block', engine: 'AutoCAD', desc: 'Sélection interactive d’axes (lignes/polylignes), filtrage strict par calque cible, détection Verticale/Horizontale/Inclinée, tri bâtiment, séquences numériques ou alphabétiques (prévisualisation 3+3, dépassement > Z, lettres exclues I/O/Q), insertion/mise à jour/remplacement des blocs d’étiquette en une transaction avec Dry-Run et rapport QA/QC.', ins: [P('entities', 'CadEntityCollection', undefined, undefined, 'Sélection AutoCAD des axes : LINE et/ou LWPOLYLINE/POLYLINE ; les textes, blocs, hachures et autres entités hors périmètre sont ignorés.')], outs: [
    P('table', 'DataTable', undefined, undefined, 'Tableau récapitulatif : Entité, Calque, Orientation, Coordonnée de tri, Ancien Tag → Nouveau Tag, Action, Statut/Alerte.'),
    P('count', 'Integer', undefined, undefined, 'Nombre d’opérations d’étiquetage (insertions + mises à jour + remplacements).'),
    P('status', 'String', undefined, undefined, 'Résumé lisible du Dry-Run ou de l’exécution transactionnelle.'),
    P('entities', 'CadEntityCollection', undefined, undefined, 'Repères/blocs d’axes concernés, réutilisables dans le flux.'),
    P('report', 'JSON', undefined, undefined, 'Rapport JSON structuré pour traçabilité QA/QC.'),
    P('detectedLayers', 'List', undefined, undefined, 'Calques détectés dans la sélection d’axes (suggestions automatiques).'),
    P('items', 'List', undefined, undefined, 'Actions élémentaires d’étiquette (endpoint, coordonnées, rotation, bloc existant).'),
  ], params: [
    par('layerFilter', 'Calques cibles / motifs (* ? , ;)', 'text', 'AXES, GRID, AXIS, AXE POTEAU, COLUMN GRID, AXES-POTEAUX', undefined, { maxLength: 500 }),
    par('includeAllLayers', 'Traiter tous les calques de la sélection', 'bool', false),
    par('confirmAllLayers', 'Confirmer « Tous les calques de la sélection »', 'bool', false),
    par('types', 'Entités d’axe analysées', 'select', 'Lignes + polylignes', ['Lignes + polylignes', 'Lignes uniquement', 'Polylignes uniquement'], { required: true }),
    par('blockName', 'Bloc d’étiquette d’axe', 'block', 'KJL_TAG_AXE', undefined, { required: true, maxLength: 120 }),
    par('attributeTag', 'Tag d’attribut à renseigner', 'text', 'AXE_LABEL', undefined, { required: true, maxLength: 120 }),
    par('toleranceDeg', 'Tolérance angulaire Vertical/Horizontal (°)', 'number', 2, undefined, { required: true, min: 0, max: 45 }),
    par('includeInclined', 'Inclure les axes inclinés/obliques', 'bool', false),
    par('horizontalSort', 'Tri des axes horizontaux', 'select', 'Bas → haut (Y croissant)', ['Bas → haut (Y croissant)', 'Haut → bas (Y décroissant)'], { required: true }),
    par('tagBottom', 'Insérer en Bas (axes verticaux)', 'bool', true),
    par('tagTop', 'Insérer en Haut (axes verticaux)', 'bool', false),
    par('tagLeft', 'Insérer à Gauche (axes horizontaux)', 'bool', true),
    par('tagRight', 'Insérer à Droite (axes horizontaux)', 'bool', false),
    par('tagStart', 'Insérer au Début (axes inclinés)', 'bool', false),
    par('tagEnd', 'Insérer à la Fin (axes inclinés)', 'bool', false),
    par('offset', 'Décalage de l’étiquette (unités du dessin)', 'number', 18, undefined, { required: true, min: 0, max: 1000000 }),
    par('blockOrientation', 'Orientation du bloc d’étiquette', 'select', 'Alignée sur l’axe', ['Alignée sur l’axe', 'Horizontale fixe (0°)'], { required: true }),
    par('blockScale', 'Échelle du bloc d’étiquette', 'number', 1, undefined, { required: true, exclusiveMin: 0, max: 10000 }),
    par('existingAction', 'Si blocs d’axes existants aux extrémités', 'select', 'Mettre à jour l’attribut', ['Mettre à jour l’attribut', 'Ignorer', 'Remplacer'], { required: true }),
    par('detectRadius', 'Rayon de détection des blocs existants', 'number', 24, undefined, { required: true, min: 0, max: 100000 }),
    par('overlapTolerance', 'Tolérance axes quasi superposés', 'number', 1, undefined, { required: true, min: 0, max: 100000 }),
    par('verticalMode', 'Axe vertical — schéma', 'select', 'Numérique (1, 2, 3…)', ['Numérique (1, 2, 3…)', 'Numérique zéro-paddé (01, 02…)', 'Alphabétique (A, B, C…)'], { required: true }),
    par('verticalPrefix', 'Axe vertical — préfixe', 'text', '', undefined, { maxLength: 24 }),
    par('verticalSuffix', 'Axe vertical — suffixe', 'text', '', undefined, { maxLength: 24 }),
    par('verticalStart', 'Axe vertical — valeur de départ', 'number', 1, undefined, { required: true, integer: true, min: 0, max: 999999 }),
    par('verticalPadding', 'Axe vertical — chiffres (zéro-padding)', 'number', 2, undefined, { required: true, integer: true, min: 1, max: 8 }),
    par('verticalOverflow', 'Verticaux > Z — dépassement (si alphabétique)', 'select', 'Tableur (…, Y, Z, AA, AB…)', ['Tableur (…, Y, Z, AA, AB…)', 'Répétition simple (…, Y, Z, AA, BB…)', 'Alphanumérique indexé (…, Z, 1A, 1B…)', 'Alphanumérique indexé (…, Z, A1, B1…)'], { required: true }),
    par('verticalExcluded', 'Axe vertical — lettres exclues', 'text', 'I, O, Q', undefined, { maxLength: 60 }),
    par('horizontalMode', 'Axe horizontal — schéma', 'select', 'Alphabétique (A, B, C…)', ['Numérique (1, 2, 3…)', 'Numérique zéro-paddé (01, 02…)', 'Alphabétique (A, B, C…)'], { required: true }),
    par('horizontalPrefix', 'Axe horizontal — préfixe', 'text', '', undefined, { maxLength: 24 }),
    par('horizontalSuffix', 'Axe horizontal — suffixe', 'text', '', undefined, { maxLength: 24 }),
    par('horizontalStart', 'Axe horizontal — valeur de départ', 'number', 1, undefined, { required: true, integer: true, min: 0, max: 999999 }),
    par('horizontalPadding', 'Axe horizontal — chiffres (zéro-padding)', 'number', 2, undefined, { required: true, integer: true, min: 1, max: 8 }),
    par('horizontalOverflow', 'Horizontaux > Z — dépassement (si alphabétique)', 'select', 'Tableur (…, Y, Z, AA, AB…)', ['Tableur (…, Y, Z, AA, AB…)', 'Répétition simple (…, Y, Z, AA, BB…)', 'Alphanumérique indexé (…, Z, 1A, 1B…)', 'Alphanumérique indexé (…, Z, A1, B1…)'], { required: true }),
    par('horizontalExcluded', 'Axe horizontal — lettres exclues', 'text', 'I, O, Q', undefined, { maxLength: 60 }),
    par('labelLayer', 'Calque des étiquettes (vide = calque de l’axe)', 'text', '', undefined, { maxLength: 120 }),
    par('autoCreateLayer', 'Créer le calque d’étiquettes s’il manque', 'bool', true),
    par('overridesJson', 'Réordonnancement / exclusions / libellés manuels (JSON)', 'textarea', '{"exclude":[],"order":[],"labels":{}}'),
  ], variants: [
    V('architecture', 'Architecture — V 1,2,3… / H A,B,C…', { layerFilter: 'AXES, GRID, AXIS, AXE POTEAU, COLUMN GRID, AXES-POTEAUX', verticalMode: 'Numérique (1, 2, 3…)', horizontalMode: 'Alphabétique (A, B, C…)', horizontalExcluded: 'I, O, Q' }, 'Trame architecturale standard avec exclusion des lettres ambiguës I/O/Q.'),
    V('structure', 'Structure — V 01,02… / H A,B,C…', { layerFilter: 'AXES, GRID, AXIS, AXE POTEAU, AXES-POTEAUX', verticalMode: 'Numérique zéro-paddé (01, 02…)', verticalPadding: 2, horizontalMode: 'Alphabétique (A, B, C…)' }, 'Repérage zéro-paddé pour plans structure.'),
    V('inverse', 'Inversé — V A,B,C… / H 1,2,3…', { verticalMode: 'Alphabétique (A, B, C…)', horizontalMode: 'Numérique (1, 2, 3…)' }, 'Axes verticaux lettrés et horizontaux numérotés.'),
    V('inclined', 'Avec axes inclinés', { includeInclined: true, tagStart: true, tagEnd: true, toleranceDeg: 2 }, 'Active la détection des obliques et l’étiquetage Début/Fin.'),
  ] },
  // ANNOTATION
  { id: 'anno.findReplace', code: 'Annotation.FindReplace', name: 'Rechercher / remplacer', cat: 'annotation', engine: 'AutoCAD', desc: 'Texte dans TEXT, MTEXT et attributs.', ins: [P('entities', 'CadEntityCollection'), P('find', 'String', 'PT-'), P('replace', 'String', 'PT-NEW-')], outs: [P('count', 'Integer')] },
  { id: 'anno.numbering', code: 'Annotation.Renumber', name: 'Renumbering', cat: 'annotation', engine: 'AutoCAD', desc: 'Renumérote une série d’annotations.', ins: [P('entities', 'CadEntityCollection'), P('prefix', 'String', 'PT-')], outs: [P('table', 'DataTable')] },
  { id: 'anno.audit', code: 'Annotation.Audit', name: 'Audit annotations', cat: 'annotation', engine: 'AutoCAD', desc: 'Hauteurs de texte, styles, échelles incohérents.', ins: [P('entities', 'CadEntityCollection')], outs: [P('issues', 'List')] },
  // CORE
  { id: 'core.count', code: 'List.Count', name: 'Compter la liste', cat: 'core', engine: 'Core', desc: 'Nombre d’éléments d’une liste / sélection.', ins: [P('list', 'List')], outs: [P('count', 'Integer')] },
  { id: 'core.sum', code: 'List.Sum', name: 'Somme', cat: 'core', engine: 'Core', desc: 'Somme numérique d’une liste.', ins: [P('list', 'List')], outs: [P('sum', 'Float')] },
  { id: 'core.sort', code: 'List.SortBy', name: 'Trier', cat: 'core', engine: 'Core', desc: 'Tri par propriété (X, longueur, handle…).', ins: [P('list', 'List')], outs: [P('sorted', 'List')], params: [par('by', 'Trier par', 'select', 'X', ['X', 'Length', 'Area', 'Handle'])] },
  { id: 'core.math', code: 'Math.Operation', name: 'Opération mathématique', cat: 'core', engine: 'Core', desc: '+ − × ÷, min/max, arrondi.', ins: [P('a', 'Float', 12), P('b', 'Float', 3)], outs: [P('result', 'Float')], params: [par('op', 'Opération', 'select', '+', ['+', '−', '×', '÷', 'min', 'max'])] },
  { id: 'core.if', code: 'Logic.If', name: 'Si / Sinon', cat: 'core', engine: 'Core', desc: 'Conditionnel sur Booléen.', ins: [P('condition', 'Boolean', true), P('ifTrue', 'Any'), P('ifFalse', 'Any')], outs: [P('result', 'Any')] },
  { id: 'core.watch', code: 'Data.Watch', name: 'Regarder (Watch)', cat: 'core', engine: 'Core', desc: 'Affiche la valeur dans le nœud et la console — le classique de Dynamo.', ins: [P('value', 'Any')], outs: [P('value', 'Any')] },
  { id: 'core.string', code: 'String.Format', name: 'Formater du texte', cat: 'core', engine: 'Core', desc: 'Concaténation et formatage.', ins: [P('text', 'String', 'Sélection : '), P('value', 'Any')], outs: [P('result', 'String')] },
  { id: 'list.fromPattern', code: 'List.FromPattern', name: 'Liste AutoCAD / jokers', cat: 'core', engine: 'Core', desc: 'Développe les calques, blocs, types DXF ou repères réels (ou motif joker PT-*, *-STRUCT, *n*) en une liste exploitable.', ins: [], outs: [P('list', 'List'), P('count', 'Integer')], params: [
    par('source', 'Source AutoCAD', 'select', 'layer', ['layer', 'block', 'etype', 'mark']),
    par('pattern', 'Motif / liste (* ?)', 'text', '*'),
    par('excludeEmpty', 'Entités présentes uniquement', 'bool', false),
  ] },
  { id: 'core.subworkflow', code: 'Workflow.SubGraph', name: 'Sous-workflow', cat: 'core', engine: 'Core', desc: 'Encapsule un groupe de nœuds réutilisable pour compacter un grand graphe. Dépliable à tout moment.', ins: [P('input', 'Any')], outs: [P('result', 'Any'), P('summary', 'String')], params: [
    par('subworkflowId', 'Identifiant', 'text', ''),
    par('label', 'Nom affiché', 'text', 'Sous-workflow'),
  ] },
  // PYTHON
  { id: 'py.script', code: 'Python.Script', name: 'Script Python personnalisé', cat: 'python', engine: 'Python', desc: 'Éditeur intégré, worker isolé (timeout, imports contrôlés), IO typés et validés.', ins: [P('entities', 'CadEntityCollection')], outs: [P('result', 'Any')], params: [par('code', 'Code Python', 'textarea', "result = [e for e in entities if e['layer'] == 'STRUCTURE']\n# worker isolé · timeout 10 s · stdlib uniquement")] },
  { id: 'py.filter', code: 'Python.FilterByLayer', name: 'Filtrer (Python)', cat: 'python', engine: 'Python', desc: 'List comprehension Python sur la sélection.', ins: [P('entities', 'CadEntityCollection')], outs: [P('filtered', 'List')], params: [par('expr', 'Condition', 'select', "layer == 'STRUCTURE'", ["layer == 'STRUCTURE'", "length > 100", "x > 250", "type == 'INSERT'", "z > 0"])] },
  { id: 'py.stats', code: 'Python.Statistics', name: 'Statistiques (Python)', cat: 'python', engine: 'Python', desc: 'Moyenne, médiane, min/max via Python/NumPy.', ins: [P('values', 'List')], outs: [P('stats', 'Dictionary')] },
  { id: 'py.json', code: 'Python.ToJSON', name: 'Convertir en JSON', cat: 'python', engine: 'Python', desc: 'Sérialisation DTO → JSON (.kjlflow compatible).', ins: [P('value', 'Any')], outs: [P('json', 'JSON')] },
  // C#
  { id: 'cs.nativeSelection', code: 'CSharp.NativeSelection', name: 'Sélection native C#', cat: 'csharp', engine: 'C#', desc: 'ICadSelectionService — transaction AutoCAD native, thread principal document (jokers * ? supportés).', ins: [P('document', 'CadDocument')], outs: [P('selection', 'SelectionSet')], params: [par('layer', 'Calque / motif (* ?)', 'layerList', 'PT-STRUCT', ['PT-STRUCT', 'STRUCTURE', 'ARCHI'])] },
  { id: 'cs.transaction', code: 'CSharp.TransactionService', name: 'Écriture transactionnelle', cat: 'csharp', engine: 'C#', desc: 'ICadTransactionService — commit/rollback explicites.', ins: [P('entities', 'CadEntityCollection')], outs: [P('status', 'String')] },
  { id: 'cs.validate', code: 'CSharp.ValidateDrawing', name: 'Valider le dessin (C#)', cat: 'csharp', engine: 'C#', desc: 'Validation native rapide des références et géométries.', ins: [P('document', 'CadDocument')], outs: [P('issues', 'List')] },
  { id: 'cs.bridgeHealth', code: 'Bridge.HealthCheck', name: 'Santé du Bridge C#', cat: 'csharp', engine: 'C#', desc: 'Interroge GET /health sur KJLAutomationStudioBridge (127.0.0.1:5280) : appId unique, version, série AutoCAD et état.', ins: [], outs: [P('status', 'Dictionary'), P('ok', 'Boolean')] },
  { id: 'cs.bridgeSelfTest', code: 'Bridge.SelfTest', name: 'Auto-test Bridge (C#)', cat: 'csharp', engine: 'C#', desc: 'Exécute KJLASTUDIO_SELFTEST (LockDocument + Transaction ForRead + Handle + roundtrip JSON).', ins: [], outs: [P('report', 'Dictionary'), P('passed', 'Boolean')] },
  { id: 'cs.bridgeCommand', code: 'Bridge.SendCommand', name: 'Commande AutoCAD (Bridge)', cat: 'csharp', engine: 'C#', desc: 'Envoie une commande native via POST /api/v1/command/execute (SendStringToExecute sur le thread principal).', ins: [P('document', 'CadDocument'), P('command', 'String', 'KJLASTUDIO_STATUS')], outs: [P('status', 'String')] },
  { id: 'cs.bridgeVerify', code: 'Bridge.VerifySuite', name: 'Vérifier Bridge (12 tests)', cat: 'csharp', engine: 'C#', desc: 'Exécute les 12 vraies sondes HTTP anti-mock sur 127.0.0.1 (nonce, selftest, pipeline, 400/401/404, concurrence).', ins: [], outs: [P('report', 'Dictionary'), P('ok', 'Boolean')] },
  // PIPELINES & FONCTIONS AUXILIAIRES AUTOCAD
  { id: 'pipe.chain', code: 'Pipeline.Chain', name: 'Pipeline AutoCAD', cat: 'pipeline', engine: 'AutoCAD', desc: 'Enchaîne vos briques/sous-tâches dans l’ordre. En mode Live, exécute un seul POST /api/v1/pipeline/execute atomique.', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet'), P('trace', 'DataTable'), P('ok', 'Boolean')], params: [par('name', 'Nom du pipeline', 'text', 'Pipeline-CAO'), par('atomic', 'Transaction atomique', 'bool', true), par('stopOnError', 'Arrêter sur erreur', 'bool', true), par('rollbackOnError', 'Rollback sur erreur', 'bool', true)] },
  { id: 'pipe.transaction', code: 'Pipeline.Transaction', name: 'Bloc Transactionnel', cat: 'pipeline', engine: 'C#', desc: 'Encapsule ses briques dans LockDocument + Transaction unique (UNDO _BE/_E, rollback garanti si erreur).', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet'), P('status', 'String')], params: [par('name', 'Nom transaction', 'text', 'TX-KJL'), par('rollbackOnError', 'Rollback sur erreur', 'bool', true)] },
  { id: 'pipe.branch', code: 'Pipeline.Branch', name: 'Aiguillage (Match / Reste)', cat: 'pipeline', engine: 'Core', desc: 'Sépare un SelectionSet en deux branches : entités conformes et entités rejetées (jokers * ? supportés).', ins: [P('entities', 'CadEntityCollection')], outs: [P('matched', 'SelectionSet'), P('rejected', 'SelectionSet')], params: [par('field', 'Champ', 'select', 'layer', ['layer', 'type', 'block', 'mark']), par('op', 'Condition', 'select', 'equals', ['equals', 'wildcard', 'startsWith', 'contains', 'notEmpty']), par('value', 'Valeur / motif (* ?)', 'text', 'STRUCTURE')] },
  { id: 'pipe.merge', code: 'Pipeline.Merge', name: 'Fusionner sélections', cat: 'pipeline', engine: 'Core', desc: 'Combine deux sélections par Handle : Union (Ajouter), Intersection ou Différence (Retirer).', ins: [P('a', 'CadEntityCollection'), P('b', 'CadEntityCollection')], outs: [P('selection', 'SelectionSet')], params: [par('mode', 'Opération', 'select', 'Union', ['Union', 'Intersection', 'Différence (A−B)'])] },
  { id: 'pipe.guard', code: 'Pipeline.Guard', name: 'Garde / Validation', cat: 'pipeline', engine: 'Core', desc: 'Bloque ou avertit le pipeline si le nombre d’entités est hors bornes [min, max].', ins: [P('entities', 'CadEntityCollection', undefined, undefined, 'Sélection à contrôler avant de poursuivre le pipeline.')], outs: [
    P('entities', 'SelectionSet', undefined, undefined, 'Entités transmises à l’étape suivante si la garde est valide.'),
    P('valid', 'Boolean', undefined, undefined, 'Vrai si le nombre d’entités respecte les bornes configurées.'),
  ], params: [
    par('min', 'Min', 'number', 1, undefined, { required: true, integer: true, min: 0 }),
    par('max', 'Max (0=∞)', 'number', 0, undefined, { required: true, integer: true, min: 0 }),
    par('onFail', 'Si échec', 'select', 'Bloquer', ['Bloquer', 'Avertir'], { required: true }),
  ], variants: [
    V('strict', 'Au moins 2 entités (bloquer)', { min: 2, max: 0, onFail: 'Bloquer' }, 'Exige au moins deux entités avant de poursuivre.'),
    V('warn', 'Avertir seulement (min 0)', { min: 0, max: 0, onFail: 'Avertir' }),
    V('max500', 'Plafonné à 500 entités', { min: 1, max: 500, onFail: 'Bloquer' }, 'Protège les traitements lourds.'),
  ] },
  { id: 'pipe.confirm', code: 'Pipeline.Confirm', name: 'Pause / Confirmation', cat: 'pipeline', engine: 'Core', desc: 'Met le workflow en attente (WaitingForUser) : l’utilisateur doit confirmer avant une opération destructive. En dry-run, auto-validée (désactivable). Un refus arrête le workflow à cet endroit.', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet'), P('confirmed', 'Boolean')], params: [par('message', 'Message de confirmation', 'text', 'Confirmer l’étape critique ?'), par('autoApproveDryRun', 'Auto-valider en dry-run', 'bool', true)] },
  { id: 'pipe.foreach', code: 'Pipeline.ForEachLayer', name: 'Boucle par calque', cat: 'pipeline', engine: 'Core', desc: 'Exécute les briques attachées séparément sur chaque calque avec rollback global atomique et tableau de synthèse.', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet'), P('summary', 'DataTable'), P('ok', 'Boolean')], params: [par('rollbackOnError', 'Rollback global atomique', 'bool', true)] },
  { id: 'pipe.forEachList', code: 'Pipeline.ForEachList', name: 'Boucle sur liste (atomique)', cat: 'pipeline', engine: 'AutoCAD', desc: 'Itère les briques attachées sur chaque élément d’une liste (calques, blocs, motifs jokers * ? ou entrée amont) avec rollback global atomique en cas d’échec.', ins: [P('entities', 'CadEntityCollection'), P('list', 'List')], outs: [P('entities', 'SelectionSet'), P('summary', 'DataTable'), P('ok', 'Boolean')], params: [
    par('targetKind', 'Type de cible', 'select', 'layer', ['layer', 'block', 'etype', 'mark']),
    par('targetPattern', 'Motif / liste (* ?)', 'text', 'PT-*'),
    par('rollbackOnError', 'Rollback global atomique', 'bool', true),
  ] },
  { id: 'pipe.sequence', code: 'Pipeline.ActionSequence', name: 'Séquence d’actions (atomique)', cat: 'pipeline', engine: 'AutoCAD', desc: 'Enchaîne une liste ordonnée d’actions / workflows sur des calques, blocs, types DXF ou jokers (* ?), avec rollback global atomique et tableau consolidé.', ins: [P('entities', 'CadEntityCollection'), P('list', 'List')], outs: [P('entities', 'SelectionSet'), P('trace', 'DataTable'), P('ok', 'Boolean'), P('rolledBack', 'Boolean')], params: [
    par('name', 'Nom de la séquence', 'text', 'Séquence-CAO'),
    par('rollbackOnError', 'Rollback global atomique', 'bool', true),
    par('sequenceJson', 'Étapes (JSON)', 'text', ''),
  ] },
  { id: 'aux.osnap', code: 'Aux.Osnap', name: 'Accrobj / Grille (OSNAP)', cat: 'pipeline', engine: 'Core', desc: 'Fonction auxiliaire : aimante les coordonnées sur un pas de grille (SNAP/OSNAP).', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet')], params: [par('grid', 'Pas (mm)', 'number', 10), par('snapZ', 'Aimanter Z', 'bool', false)] },
  { id: 'aux.ucs', code: 'Aux.UcsTransform', name: 'Conversion SCU (UCS)', cat: 'pipeline', engine: 'Core', desc: 'Fonction auxiliaire : transforme les coordonnées entre SCG (WCS) et SCU local (UCS).', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet')], params: [par('dir', 'Sens', 'select', 'WCS→UCS', ['WCS→UCS', 'UCS→WCS']), par('ox', 'Origine X', 'number', 0), par('oy', 'Origine Y', 'number', 0), par('angle', 'Angle Z (°)', 'number', 0)] },
  { id: 'aux.units', code: 'Aux.UnitConvert', name: 'Unités (-DWGUNITS)', cat: 'pipeline', engine: 'Core', desc: 'Fonction auxiliaire : convertit longueurs et surfaces (mm, cm, m, in, ft).', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet')], params: [par('from', 'De', 'select', 'mm', ['mm', 'cm', 'm', 'in', 'ft']), par('to', 'Vers', 'select', 'm', ['mm', 'cm', 'm', 'in', 'ft'])] },
  { id: 'aux.overkill', code: 'Aux.Overkill', name: 'Dédupliquer (OVERKILL)', cat: 'pipeline', engine: 'AutoCAD', desc: 'Fonction auxiliaire : élimine les entités superposées selon une tolérance.', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet'), P('removed', 'Integer')], params: [par('tolerance', 'Tolérance', 'number', 0.01), par('ignoreLayer', 'Ignorer calque', 'bool', false)] },
  { id: 'aux.flatten', code: 'Aux.Flatten', name: 'Aplatir 2D (FLATTEN)', cat: 'pipeline', engine: 'AutoCAD', desc: 'Fonction auxiliaire : projette toutes les entités à Z=0 (ou élévation cible).', ins: [P('entities', 'CadEntityCollection')], outs: [P('entities', 'SelectionSet')], params: [par('targetZ', 'Z cible', 'number', 0)] },
  // EXCEL
  { id: 'xl.export', code: 'Excel.ExportEntities', name: 'Exporter vers Excel', cat: 'excel', engine: 'Excel', desc: 'Génère un classeur XLSX (OpenPyXL) — jamais d’écrasement silencieux.', ins: [P('entities', 'CadEntityCollection', undefined, undefined, 'Entités ou tableau à exporter vers Excel.'), P('path', 'FilePath', 'C:\\Rapports\\inventaire.xlsx', undefined, 'Chemin du classeur XLSX à générer.')], outs: [
    P('workbook', 'ExcelWorkbook', undefined, undefined, 'Classeur Excel généré, avec son chemin et ses feuilles.'),
    P('rows', 'Integer', undefined, undefined, 'Nombre de lignes exportées dans le classeur.'),
  ] },
  { id: 'xl.table', code: 'Excel.CreateTable', name: 'Créer un tableau', cat: 'excel', engine: 'Excel', desc: 'DataTable structurée prête pour XL / CSV / JSON.', ins: [P('entities', 'CadEntityCollection')], outs: [P('table', 'DataTable')] },
  { id: 'xl.readCell', code: 'Excel.ReadCell', name: 'Lire une cellule', cat: 'excel', engine: 'Excel', desc: 'Lecture cellule / plage nommée (OpenPyXL sur fichier exports/ ou tableau en session).', ins: [P('cell', 'String', 'B4')], outs: [P('value', 'Any')], params: [par('filename', 'Fichier XLSX (exports/)', 'text', ''), par('sheet', 'Feuille', 'text', '')] },
  { id: 'xl.merge', code: 'Excel.MergeReport', name: 'Rapport consolidé', cat: 'excel', engine: 'Excel', desc: 'Fusionne plusieurs tableaux pour un rapport.', ins: [P('tables', 'List')], outs: [P('workbook', 'ExcelWorkbook')] },
  // QAQC
  { id: 'qa.audit', code: 'QAQC.AuditDrawing', name: 'Audit QA/QC complet', cat: 'qaqc', engine: 'AutoCAD', desc: 'Règles configurables : calque interdit, attribut manquant, géométrie nulle, hors limites…', ins: [P('entities', 'CadEntityCollection')], outs: [P('issues', 'List'), P('score', 'Integer')] },
  { id: 'qa.duplicates', code: 'Cleanup.FindDuplicates', name: 'Doublons géométriques', cat: 'qaqc', engine: 'AutoCAD', desc: 'Entités superposées / dupliquées.', ins: [P('entities', 'CadEntityCollection')], outs: [P('issues', 'List')] },
  { id: 'qa.purgeReport', code: 'Cleanup.Report', name: 'Rapport de nettoyage', cat: 'qaqc', engine: 'AutoCAD', desc: 'Purge, couches/blocs inutilisés, zéro-longueur — destructif confirmé séparément.', ins: [P('document', 'CadDocument')], outs: [P('report', 'Dictionary')] },
  // FILE / BATCH
  { id: 'file.batch', code: 'Batch.ProcessDWGs', name: 'Traitement batch DWG', cat: 'file', engine: 'AutoCAD', desc: 'Folder → filtre → workflow séquentiel isolé par document, reprise sur échec.', ins: [P('folder', 'FilePath', 'C:\\Plans\\R+2')], outs: [P('report', 'DataTable')] },
  { id: 'file.exportPdf', code: 'File.ExportPDF', name: 'Exporter en PDF', cat: 'file', engine: 'AutoCAD', desc: 'Export des layouts en PDF.', ins: [P('document', 'CadDocument')], outs: [P('path', 'FilePath')] },
  { id: 'file.exportDxf', code: 'File.ExportDXF', name: 'Exporter en DXF', cat: 'file', engine: 'AutoCAD', desc: 'DXF via ezdxf / plugin natif.', ins: [P('document', 'CadDocument')], outs: [P('path', 'FilePath')] },
  { id: 'file.quantity', code: 'BIM.QuantityTakeoff', name: 'Métré / Quantités', cat: 'qaqc', engine: 'AutoCAD', desc: 'Comptages blocs, linéiques, surfaces par calque — prêt pour Excel.', ins: [P('entities', 'CadEntityCollection')], outs: [P('quantities', 'DataTable')] },
];
export const nodeDef = (id: string) => NODE_CATALOG.find(n => n.id === id)!;

/* ---------- MOCK DWG ---------- */
export interface CadEnt { handle: string; type: string; layer: string; block?: string; text?: string; x: number; y: number; z: number; length: number; area: number; color: string; lt: string; mark?: string; rot: number; scale?: number; hText?: number; points?: { x: number; y: number; z: number; bulge?: number }[]; start?: { x: number; y: number; z: number }; end?: { x: number; y: number; z: number }; closed?: boolean; radius?: number; cx?: number; cy?: number; startAngle?: number; endAngle?: number; bounds?: { min: { x: number; y: number }; max: { x: number; y: number } }; attrs?: Record<string, string> }
export interface LayerRow { name: string; color: string; on: boolean; locked: boolean; frozen: boolean; count: number }

export const DOCUMENT = {
  name: 'PLAN_ETAGE_R+2.dwg', path: 'C:\\KJL\\Projets\\Tour Horizon\\PLAN_ETAGE_R+2.dwg',
  units: 'Millimètres (mm)', layout: 'Model', version: 'AutoCAD 2026', extentsMin: { x: 0, y: 0, z: 0 }, extentsMax: { x: 600, y: 400, z: 18 },
  handles: '248 entités · 6 layouts · XREF structure lié',
};

function buildEntities(): CadEnt[] {
  const out: CadEnt[] = [];
  let n = 0x2A00;
  const h = () => (n += 7).toString(16).toUpperCase();
  const blocks = ['PT-A1', 'PT-A1', 'PT-B2', 'COL-300', 'BEAM-01'];
  for (let i = 0; i < 16; i++) {
    const b = blocks[i % blocks.length];
    out.push({ handle: h(), type: 'INSERT', layer: i > 12 ? 'PT-STRUCT' : 'STRUCTURE', block: b, x: 60 + (i % 4) * 140 + (i * 13) % 40, y: 70 + Math.floor(i / 4) * 95, z: i % 3 === 0 ? 3.2 : 0, length: 0, area: 0, color: '#fb923c', lt: 'Continuous', mark: `PT-${101 + i}`, rot: (i * 15) % 90 });
  }
  for (let i = 0; i < 10; i++) {
    const x = 40 + i * 52, y = 50 + (i % 3) * 130, len = 120 + (i * 37) % 220;
    out.push({ handle: h(), type: 'LINE', layer: i < 7 ? 'ARCHI' : 'STRUCTURE', x, y, z: 0, length: len, area: 0, color: '#94a3b8', lt: 'Continuous', rot: 0,
      start: { x, y, z: 0 }, end: { x: x + len, y, z: 0 } });
  }
  for (const x of [150, 300, 450]) {
    out.push({ handle: h(), type: 'LINE', layer: 'AXES-POTEAUX', x, y: 40, z: 0, length: 320, area: 0, color: '#f97316', lt: 'Continuous', rot: 90,
      start: { x, y: 40, z: 0 }, end: { x, y: 360, z: 0 } });
  }
  for (const y of [120, 260]) {
    out.push({ handle: h(), type: 'LINE', layer: 'AXES-POTEAUX', x: 60, y, z: 0, length: 480, area: 0, color: '#f97316', lt: 'Continuous', rot: 0,
      start: { x: 60, y, z: 0 }, end: { x: 540, y, z: 0 } });
  }
  for (let i = 0; i < 6; i++) out.push({ handle: h(), type: 'TEXT', layer: 'ARCHI', text: i === 4 ? '' : `LOCAL ${i + 1}`, x: 90 + i * 85, y: 120 + (i % 2) * 160, z: 0, length: 0, area: 0, color: '#fde047', lt: 'Continuous', hText: i === 5 ? 8 : 25, rot: 0 });
  for (let i = 0; i < 5; i++) {
    const x = 120 + i * 95, y = 90 + (i % 2) * 170;
    const w = 70 + i * 8, hh = 38 + i * 4;
    out.push({ handle: h(), type: 'LWPOLYLINE', layer: i === 4 ? '0' : 'ELECTRICITE', x, y, z: 0, length: 320 + i * 40, area: 4500 + i * 900, color: '#a3e635', lt: 'Continuous', mark: i === 4 ? undefined : `ZONE-${i + 1}`, rot: 0, closed: true,
      points: [
        { x: x - w / 2, y: y - hh / 2, z: 0 },
        { x: x + w / 2, y: y - hh / 2, z: 0 },
        { x: x + w / 2, y: y + hh / 2, z: 0 },
        { x: x - w / 2, y: y + hh / 2, z: 0 },
      ] });
  }
  for (let i = 0; i < 4; i++) out.push({ handle: h(), type: 'CIRCLE', layer: 'PLOMBERIE', x: 150 + i * 120, y: 200 + (i % 2) * 90, z: 0, length: 0, area: Math.PI * 60 * 60, color: '#38bdf8', lt: 'Continuous', rot: 0 });
  out.push({ handle: h(), type: 'LINE', layer: 'DEFPOINTS', x: 590, y: 390, z: 0, length: 0, area: 0, color: '#f87171', lt: 'Continuous', rot: 0 });
  out.push({ handle: '2A1F', type: 'INSERT', layer: 'STRUCTURE', block: 'GRID-BUBBLE', x: 30, y: 30, z: 0, length: 0, area: 0, color: '#f472b6', lt: 'Continuous', mark: 'AXE-A', rot: 0 });
  out.push({ handle: h(), type: 'DIMENSION', layer: 'ARCHI', text: '4200', x: 60, y: 370, z: 0, length: 4200, area: 0, color: '#fde047', lt: 'Continuous', rot: 0 });
  return out;
}
export const INITIAL_ENTITIES: CadEnt[] = buildEntities();

export const INITIAL_LAYERS: LayerRow[] = [
  { name: 'STRUCTURE', color: '#fb923c', on: true, locked: false, frozen: false, count: 9 },
  { name: 'PT-STRUCT', color: '#f472b6', on: true, locked: false, frozen: false, count: 3 },
  { name: 'AXES-POTEAUX', color: '#f97316', on: true, locked: false, frozen: false, count: 5 },
  { name: 'ARCHI', color: '#e2e8f0', on: true, locked: false, frozen: false, count: 14 },
  { name: 'PLOMBERIE', color: '#38bdf8', on: true, locked: false, frozen: false, count: 4 },
  { name: 'ELECTRICITE', color: '#a3e635', on: true, locked: true, frozen: false, count: 4 },
  { name: '0', color: '#94a3b8', on: true, locked: false, frozen: false, count: 1 },
  { name: 'DEFPOINTS', color: '#f87171', on: false, locked: false, frozen: true, count: 1 },
  { name: 'XREF-STRUCT', color: '#64748b', on: true, locked: true, frozen: false, count: 0 },
];

export const BLOCK_ROWS = [
  { name: 'PT-A1', count: 7, attrs: 'MARK, TYPE, NIVEAU', dyn: true, unused: false },
  { name: 'PT-B2', count: 3, attrs: 'MARK, TYPE', dyn: false, unused: false },
  { name: 'COL-300', count: 4, attrs: 'MARK, SECTION', dyn: true, unused: false },
  { name: 'BEAM-01', count: 3, attrs: 'MARK', dyn: false, unused: false },
  { name: 'GRID-BUBBLE', count: 1, attrs: 'AXE', dyn: false, unused: false },
  { name: 'OLD-SYM-2019', count: 0, attrs: '—', dyn: false, unused: true },
];

export const selSummary = (ents: CadEnt[]) => `${ents.length} entité${ents.length > 1 ? 's' : ''}`;
export const fmtVal = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') return v.length > 64 ? v.slice(0, 64) + '…' : v;
  if (Array.isArray(v)) {
    if (v.length && typeof v[0] === 'object' && v[0] && 'handle' in (v[0] as object)) return `SelectionSet · ${(v as CadEnt[]).length} entités [${(v as CadEnt[]).slice(0, 3).map(e => e.handle).join(', ')}…]`;
    return `[${v.slice(0, 3).map(fmtVal).join(', ')}${v.length > 3 ? ` … +${v.length - 3}` : ''}]`;
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.entities)) return `SelectionSet · ${(o.entities as CadEnt[]).length} entités`;
    if (Array.isArray(o.rows)) return `DataTable · ${(o.rows as unknown[]).length} lignes`;
    if ('name' in o && 'path' in o) return `${o.name}`;
    if ('x' in o && 'y' in o) return `(${Number(o.x).toFixed(1)}, ${Number(o.y).toFixed(1)}, ${Number(o.z ?? 0).toFixed(1)})`;
    return JSON.stringify(v).slice(0, 72);
  }
  return String(v);
};
