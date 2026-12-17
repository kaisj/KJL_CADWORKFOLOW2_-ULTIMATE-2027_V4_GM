import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LEGACY_INSECURE_TOKEN = 'kjl_autostudio_4d7a9c2e8f1b';

function readValidToken(filePath, minLen = 32) {
  try {
    const val = fs.readFileSync(filePath, 'utf8').trim();
    if (val.length >= minLen && val !== LEGACY_INSECURE_TOKEN) return val;
  } catch { /* absent ou illisible */ }
  return '';
}

function readDeployedBridgeToken() {
  const candidates = [];
  if (process.env.APPDATA) {
    candidates.push(
      path.join(process.env.APPDATA, 'Autodesk', 'ApplicationPlugins', 'KJLAutomationStudioBridge.bundle', 'Contents', 'bridge.config.json'),
      path.join(process.env.APPDATA, 'KJLAutomationStudio', 'bridge.config.json'),
    );
  }
  if (process.env.PROGRAMDATA) {
    candidates.push(
      path.join(process.env.PROGRAMDATA, 'Autodesk', 'ApplicationPlugins', 'KJLAutomationStudioBridge.bundle', 'Contents', 'bridge.config.json'),
    );
  }
  for (const cfgPath of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
      const tok = typeof parsed?.authToken === 'string' ? parsed.authToken.trim() : '';
      if (tok.length >= 16 && tok !== LEGACY_INSECURE_TOKEN) return tok;
    } catch { /* absent ou JSON invalide */ }
  }
  return '';
}

function userCacheTokenPath() {
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir();
    return path.join(base, 'KJLAutomationStudio', 'local-api-token');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'kjl-autostudio', 'local-api-token');
}

function writeTokenSafe(filePath, token) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(filePath, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch { /* non bloquant */ }
}

/**
 * Retourne un jeton local fort et cohérent avec le plugin AutoCAD déployé,
 * sans jamais l'afficher dans les journaux.
 */
export function loadOrCreateLocalApiToken(root) {
  const injected = String(process.env.KJL_API_TOKEN || '').trim();
  if (injected) return injected;

  const explicitFile = process.env.KJL_API_TOKEN_FILE;
  if (explicitFile) {
    const existing = readValidToken(explicitFile, 32);
    if (existing) return existing;
    const token = `kjl_${randomBytes(32).toString('base64url')}`;
    fs.mkdirSync(path.dirname(explicitFile), { recursive: true, mode: 0o700 });
    try {
      fs.writeFileSync(explicitFile, `${token}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      return token;
    } catch (err) {
      if (err?.code === 'EEXIST') return fs.readFileSync(explicitFile, 'utf8').trim();
      throw err;
    }
  }

  const repoTokenFile = path.join(root, '.kjl_cache', 'local-api-token');
  const sharedUserFile = userCacheTokenPath();

  // 1. Si le plugin C# est déjà déployé dans ApplicationPlugins, adopter son authToken
  //    afin d'éviter tout 401 UNAUTHORIZED lors d'une copie/mise à jour de dossier du studio.
  const deployedToken = readDeployedBridgeToken();
  if (deployedToken) {
    writeTokenSafe(repoTokenFile, deployedToken);
    writeTokenSafe(sharedUserFile, deployedToken);
    return deployedToken;
  }

  // 2. Sinon réutiliser le cache local du dépôt ou le cache utilisateur partagé.
  const repoToken = readValidToken(repoTokenFile, 32);
  if (repoToken) {
    writeTokenSafe(sharedUserFile, repoToken);
    return repoToken;
  }
  const sharedToken = readValidToken(sharedUserFile, 32);
  if (sharedToken) {
    writeTokenSafe(repoTokenFile, sharedToken);
    return sharedToken;
  }

  // 3. Création atomique d'un nouveau jeton fort.
  const token = `kjl_${randomBytes(32).toString('base64url')}`;
  fs.mkdirSync(path.dirname(repoTokenFile), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(repoTokenFile, `${token}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    writeTokenSafe(sharedUserFile, token);
    return token;
  } catch (err) {
    if (err?.code === 'EEXIST') return fs.readFileSync(repoTokenFile, 'utf8').trim();
    throw err;
  }
}
