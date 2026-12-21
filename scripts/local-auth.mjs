import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LEGACY_INSECURE_TOKEN = 'kjl_autostudio_4d7a9c2e8f1b';
const MIN_TOKEN_LENGTH = 32;
const TRUSTED_SERVICE = 'KJLAutomationStudioBridge';
const TRUSTED_APP_ID = 'kjl.autocad.automation.studio.bridge';

function isValidToken(value) {
  return typeof value === 'string' && value.length >= MIN_TOKEN_LENGTH && value !== LEGACY_INSECURE_TOKEN;
}

function readValidToken(filePath, minLen = MIN_TOKEN_LENGTH) {
  try {
    const val = fs.readFileSync(filePath, 'utf8').trim();
    if (val.length >= minLen && val !== LEGACY_INSECURE_TOKEN) return val;
  } catch { /* absent ou illisible */ }
  return '';
}

function applyRestrictiveAcl(filePath) {
  if (process.platform !== 'win32') return;
  try {
    const user = os.userInfo().username;
    if (!user) return;
    spawnSync('icacls', [filePath, '/inheritance:r', '/grant:r', `${user}:F`], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 5000,
    });
  } catch { /* meilleur effort : le jeton reste protégé par le dossier utilisateur */ }
}

function isTrustedProgramDataConfig(cfgPath, parsed) {
  try {
    const real = fs.realpathSync(cfgPath);
    const expectedRoot = path.resolve(process.env.PROGRAMDATA || '', 'Autodesk', 'ApplicationPlugins');
    const rel = path.relative(expectedRoot, real);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
    const st = fs.lstatSync(cfgPath);
    if (!st.isFile() || st.isSymbolicLink()) return false;
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.bundleName === 'string' && parsed.bundleName !== TRUSTED_SERVICE) return false;
      if (typeof parsed.appId === 'string' && parsed.appId !== TRUSTED_APP_ID) return false;
    }
    if (process.platform === 'win32') {
      const acl = spawnSync('icacls', [cfgPath], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      if (acl.status !== 0 || !acl.stdout) return false;
      const broadWrite = /(Everyone|Tout le monde|BUILTIN\\Users|BUILTIN\\Utilisateurs|Authenticated Users|Utilisateurs authentifi[^\s:]*|\\Users):/i;
      for (const line of acl.stdout.split(/\r?\n/)) {
        if (!broadWrite.test(line)) continue;
        if (/\((?:M|F|W|WD|AD|WA|D|MW)\)/i.test(line)) return false;
      }
    } else if ((fs.statSync(cfgPath).mode & 0o022) !== 0) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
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
      let isProgramData = false;
      if (process.env.PROGRAMDATA) {
        const relToProgramData = path.relative(path.resolve(process.env.PROGRAMDATA), path.resolve(cfgPath));
        isProgramData = Boolean(relToProgramData) && !relToProgramData.startsWith('..') && !path.isAbsolute(relToProgramData);
      }
      const st = fs.lstatSync(cfgPath);
      if (!st.isFile() || st.isSymbolicLink()) continue;
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
      if (isProgramData && !isTrustedProgramDataConfig(cfgPath, parsed)) continue;
      const tok = typeof parsed?.authToken === 'string' ? parsed.authToken.trim() : '';
      if (isValidToken(tok)) return tok;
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
    try { fs.chmodSync(filePath, 0o600); } catch { /* Windows */ }
    applyRestrictiveAcl(filePath);
  } catch { /* non bloquant */ }
}

function createTokenExclusive(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const token = `kjl_${randomBytes(32).toString('base64url')}`;
  try {
    fs.writeFileSync(filePath, `${token}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try { fs.chmodSync(filePath, 0o600); } catch { /* Windows */ }
    applyRestrictiveAcl(filePath);
    return token;
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    const existing = readValidToken(filePath, MIN_TOKEN_LENGTH);
    if (existing) return existing;
    throw new Error(`Jeton local invalide ou absent dans ${filePath} (minimum ${MIN_TOKEN_LENGTH} caractères requis).`);
  }
}

/**
 * Retourne un jeton local fort et cohérent avec le plugin AutoCAD déployé,
 * sans jamais l'afficher dans les journaux.
 */
export function loadOrCreateLocalApiToken(root) {
  const injected = String(process.env.KJL_API_TOKEN || '').trim();
  if (injected) {
    if (!isValidToken(injected)) {
      throw new Error(`KJL_API_TOKEN invalide : minimum ${MIN_TOKEN_LENGTH} caractères requis et jeton hérité interdit.`);
    }
    return injected;
  }

  const explicitFile = process.env.KJL_API_TOKEN_FILE;
  if (explicitFile) {
    const existing = readValidToken(explicitFile, MIN_TOKEN_LENGTH);
    if (existing) return existing;
    return createTokenExclusive(explicitFile);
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
  const repoToken = readValidToken(repoTokenFile, MIN_TOKEN_LENGTH);
  if (repoToken) {
    applyRestrictiveAcl(repoTokenFile);
    writeTokenSafe(sharedUserFile, repoToken);
    return repoToken;
  }
  const sharedToken = readValidToken(sharedUserFile, MIN_TOKEN_LENGTH);
  if (sharedToken) {
    writeTokenSafe(repoTokenFile, sharedToken);
    return sharedToken;
  }

  // 3. Création atomique d'un nouveau jeton fort.
  const token = createTokenExclusive(repoTokenFile);
  writeTokenSafe(sharedUserFile, token);
  return token;
}
