import type { NodeDef, PortDef } from '../catalog';

const PORT_NAME_HINTS: Record<string, string> = {
  document: 'Document AutoCAD avec lequel travailler.',
  documents: 'Liste des documents DWG ouverts.',
  selection: 'Ensemble d’entités sélectionnées.',
  entities: 'Entités traitées, transmises à l’étape suivante.',
  entity: 'Entité CAD unique.',
  points: 'Points calculés (coordonnées X/Y/Z).',
  point: 'Point 3D (X/Y/Z).',
  count: 'Nombre d’éléments obtenus ou traités.',
  table: 'Tableau de lignes/colonnes exploitable (Excel, tableau AutoCAD).',
  rows: 'Nombre de lignes du tableau.',
  values: 'Valeurs extraites, dans l’ordre des entités.',
  value: 'Valeur transmise telle quelle.',
  handles: 'Handles hexadécimaux uniques des entités.',
  issues: 'Liste des anomalies détectées.',
  info: 'Informations structurées du document.',
  report: 'Rapport structuré de l’opération.',
  trace: 'Journal détaillé de l’exécution.',
  result: 'Résultat produit par cette étape.',
  status: 'Message court décrivant l’état ou le résultat de l’opération.',
  ok: 'Vrai si l’opération a réussi.',
  valid: 'Vrai si la condition de validation est respectée.',
  confirmed: 'Vrai si l’utilisateur ou le mode dry-run a confirmé.',
  passed: 'Vrai si tous les contrôles sont passés.',
  skipped: 'Nombre ou liste d’éléments ignorés.',
  workbook: 'Classeur Excel généré.',
  json: 'Données JSON sérialisables.',
  text: 'Texte produit ou extrait.',
  texts: 'Textes extraits des entités.',
  layers: 'Liste des calques.',
  blocks: 'Liste des définitions ou références de blocs.',
  list: 'Liste de valeurs ou d’éléments.',
  sorted: 'Liste triée.',
  attributes: 'Attributs clé/valeur des blocs.',
  groups: 'Regroupement par clé (calque, type, bloc…).',
  stats: 'Statistiques calculées (moyenne, min, max…).',
  units: 'Unité de dessin (INSUNITS).',
  layout: 'Nom du layout actif.',
  min: 'Coordonnée minimale du cadrage.',
  max: 'Coordonnée maximale du cadrage.',
  distance: 'Distance calculée.',
  angle: 'Angle calculé en degrés.',
  centroid: 'Point central de l’ensemble.',
  area: 'Surface calculée.',
  length: 'Longueur calculée.',
  geometry: 'Données géométriques converties en DTO.',
  removed: 'Nombre d’éléments supprimés ou dédupliqués.',
};

const PORT_TYPE_HINTS: Record<string, string> = {
  Boolean: 'Booléen (vrai/faux)',
  Integer: 'Nombre entier',
  Float: 'Nombre décimal',
  String: 'Texte',
  List: 'Liste de valeurs',
  Dictionary: 'Dictionnaire clé/valeur',
  Point3D: 'Point 3D (X/Y/Z)',
  Point2D: 'Point 2D (X/Y)',
  Vector: 'Vecteur',
  Geometry: 'Géométrie DTO',
  CadEntity: 'Entité CAD',
  CadEntityCollection: 'Collection d’entités CAD',
  SelectionSet: 'Sélection d’entités CAD',
  CadHandle: 'Handle hexadécimal',
  CadLayer: 'Calque AutoCAD',
  CadBlock: 'Bloc AutoCAD',
  CadDocument: 'Document AutoCAD',
  DataTable: 'Tableau de données',
  ExcelWorkbook: 'Classeur Excel',
  FilePath: 'Chemin de fichier',
  JSON: 'Données JSON',
  Null: 'Valeur vide',
  Any: 'Donnée libre',
};

export function describePort(def: NodeDef, direction: 'in' | 'out', port: PortDef): string {
  const explicit = (port.desc || '').trim();
  if (explicit) return explicit;
  const byName = PORT_NAME_HINTS[port.name.toLowerCase()];
  if (byName) return byName;
  const typeHint = PORT_TYPE_HINTS[port.type] || 'Donnée';
  return direction === 'out'
    ? `${typeHint} produit par « ${def.name} ».`
    : `${typeHint} attendu par « ${def.name} ».`;
}

export function multipleOutputsHint(def: NodeDef): string | null {
  if (def.outs.length <= 1) return null;
  return 'Plusieurs sorties indépendantes : chaque broche transporte une donnée différente. Reliez uniquement celle dont vous avez besoin ; les autres peuvent alimenter d’autres branches.';
}
