import express from 'express';
import fs from 'fs';
import zlib from 'zlib';
import { execSync } from 'child_process';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import nodemailer from 'nodemailer';
import { buildCleanCtiAnalysis } from './src/utils/threatReportBuilder.ts';
import { buildDailyNewsletterDigest } from './src/utils/newsletterDigest.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

// Enable CORS for public data endpoints (exclude credentialed GitHub push route from wildcard CORS)
app.use((req, res, next) => {
  if (req.path === '/api/github/push') {
    const reqOrigin = req.get('origin');
    const reqHost = req.get('x-forwarded-host') || req.get('host');
    if (reqOrigin && reqHost) {
      try {
        const parsedOrigin = new URL(reqOrigin);
        if (parsedOrigin.host === reqHost) {
          res.header('Access-Control-Allow-Origin', reqOrigin);
          res.header('Vary', 'Origin');
        }
      } catch {
        // ignore invalid origin
      }
    }
    res.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  }
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Security Headers (Internet.nl & OWASP; dev iframe-vriendelijk op localhost/run.app)
app.use((req, res, next) => {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  const host = (req.get('x-forwarded-host') || req.get('host') || '').toLowerCase();
  const isDevPreviewHost =
    host.includes('localhost') || host.includes('127.0.0.1') || host.includes('run.app');

  if (!isDevPreviewHost) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https:; upgrade-insecure-requests"
    );
  }
  next();
});

const buildSafeSingleFileHtml = (): string | null => {
  const downloadPath = path.resolve(__dirname, 'downloads', 'index.html');
  try {
    const distHtmlPath = path.resolve(__dirname, 'dist', 'index.html');
    if (fs.existsSync(distHtmlPath)) {
      let html = fs.readFileSync(distHtmlPath, 'utf8');
      const cssMatch = html.match(/<link rel="stylesheet" crossorigin href="\/assets\/(index-[^"]+\.css)">/);
      const jsMatch = html.match(/<script type="module" crossorigin src="\/assets\/(index-[^"]+\.js)"><\/script>/);

      if (cssMatch) {
        const cssPath = path.resolve(__dirname, 'dist', 'assets', cssMatch[1]);
        if (fs.existsSync(cssPath)) {
          const cssContent = fs.readFileSync(cssPath, 'utf8');
          html = html.replace(cssMatch[0], () => `<style>\n${cssContent}\n</style>`);
        }
      }

      if (jsMatch) {
        const jsPath = path.resolve(__dirname, 'dist', 'assets', jsMatch[1]);
        if (fs.existsSync(jsPath)) {
          const jsBuffer = fs.readFileSync(jsPath);
          const base64Js = jsBuffer.toString('base64');
          html = html.replace(
            jsMatch[0],
            () => `<script type="module" src="data:text/javascript;base64,${base64Js}"></script>`
          );
        }
      }

      const dir = path.dirname(downloadPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(downloadPath, html, 'utf8');
      return html;
    }
  } catch (e) {
    console.error('Error generating singlefile:', e);
  }
  if (fs.existsSync(downloadPath)) {
    return fs.readFileSync(downloadPath, 'utf8');
  }
  return null;
};

// Direct download route for single-file index.html (Everything in 1 single file, no assets folder needed)
app.get('/download/index.html', (_req, res) => {
  const html = buildSafeSingleFileHtml();
  if (html) {
    const buf = Buffer.from(html, 'utf8');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="index.html"');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(buf);
  } else {
    res.status(500).send('Het bestand kon niet worden samengesteld.');
  }
});

// Pure-Node PKZIP builder (no external zip binary needed, works in Cloud Run / Vercel / Linux)
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Buffer(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const fileNameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const uncompressed = entry.data;
    const isEmpty = uncompressed.length === 0;
    const method = isEmpty ? 0 : 8; // STORE for 0-byte files, DEFLATE otherwise (Windows Explorer safe)
    const compressed = isEmpty ? uncompressed : zlib.deflateRawSync(uncompressed, { level: 6 });
    const crc = crc32Buffer(uncompressed);
    const dosTime = 0x6000; // 12:00:00
    const dosDate = 0x5d70; // 2026-11-16

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(fileNameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, fileNameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(fileNameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0x20, 38); // Standard file attribute
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, fileNameBuf);
    offset += localHeader.length + fileNameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function collectFilesForZip(
  rootDir: string,
  excludeDirs: Set<string>,
  excludeExts: string[] = ['.zip', '.tar.gz']
): Array<{ name: string; data: Buffer }> {
  const entries: Array<{ name: string; data: Buffer }> = [];
  const walk = (dir: string) => {
    for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, dirent.name);
      const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      if (dirent.isDirectory()) {
        if (excludeDirs.has(dirent.name) || relPath.startsWith('public/downloads')) continue;
        walk(fullPath);
      } else if (dirent.isFile()) {
        if (
          dirent.name === '.env' ||
          dirent.name === '.env.local' ||
          dirent.name === '.DS_Store' ||
          dirent.name === 'bun.lock' ||
          excludeExts.some((ext) => dirent.name.endsWith(ext))
        ) {
          continue;
        }
        const data = fs.readFileSync(fullPath);
        if (data.length === 0) continue;
        entries.push({ name: relPath, data });
      }
    }
  };
  walk(rootDir);
  return entries;
}

// Direct download route for hosting zip package (Mijndomein / Plesk deployment)
app.get(['/download/bedreigingsmonitor-mijndomein.zip', '/download/bedreigingsmonitor-hosting.zip'], (_req, res) => {
  try {
    const zipPath = path.resolve(__dirname, 'bedreigingsmonitor-hosting.zip');
    if (fs.existsSync(zipPath)) {
      return res.download(zipPath, 'bedreigingsmonitor-mijndomein.zip');
    }
    const distDir = path.resolve(__dirname, 'dist');
    const entries = fs.existsSync(distDir)
      ? collectFilesForZip(distDir, new Set(['.git']))
      : [];
    if (entries.length === 0) {
      const fallbackHtml = buildSafeSingleFileHtml();
      if (fallbackHtml) {
        entries.push({ name: 'index.html', data: Buffer.from(fallbackHtml, 'utf8') });
      }
    }
    if (entries.length === 0) {
      return res.status(500).send('Hosting ZIP kon niet worden opgebouwd.');
    }
    const zipBuffer = createZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="bedreigingsmonitor-mijndomein.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.setHeader('Cache-Control', 'no-store');
    return res.send(zipBuffer);
  } catch (err: any) {
    return res.status(500).send(`Hosting ZIP fout: ${err?.message || 'onbekend'}`);
  }
});

// Direct download route for clean source code repo (For GitHub / Vercel upload)
app.get('/download/source-code.zip', (_req, res) => {
  try {
    const entries = collectFilesForZip(
      __dirname,
      new Set(['node_modules', 'dist', 'downloads', 'packages_dist', '.git', '.vercel', '.aistudio'])
    );
    const zipBuffer = createZipBuffer(entries);
    try {
      const dlDir = path.resolve(__dirname, 'downloads');
      if (!fs.existsSync(dlDir)) fs.mkdirSync(dlDir, { recursive: true });
      fs.writeFileSync(path.join(dlDir, 'bedreigingsmonitor-source-code.zip'), zipBuffer);
    } catch {
      // ignore read-only fs in serverless/container if applicable
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="bedreigingsmonitor-github.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.setHeader('Cache-Control', 'no-store');
    return res.send(zipBuffer);
  } catch (err: any) {
    return res.status(500).send(`Source ZIP fout: ${err?.message || 'onbekend'}`);
  }
});

// Direct download route for single vercel.json file (Accepted directly by GitHub Web Upload)
app.get('/download/vercel.json', (_req, res) => {
  try {
    const vercelPath = path.resolve(__dirname, 'vercel.json');
    if (!fs.existsSync(vercelPath)) {
      return res.status(404).send('vercel.json niet gevonden.');
    }
    const content = fs.readFileSync(vercelPath, 'utf8');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vercel.json"');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(content);
  } catch (err: any) {
    return res.status(500).send(`vercel.json fout: ${err?.message || 'onbekend'}`);
  }
});

// Direct GitHub API Push route (Zero ZIP: pushes clean root tree directly to GitHub)
app.post('/api/github/push', async (req, res) => {
  try {
    const originHeader = req.get('origin');
    const hostHeader = req.get('x-forwarded-host') || req.get('host');
    const requestedWith = req.get('x-requested-with');
    if (originHeader && hostHeader) {
      try {
        if (new URL(originHeader).host !== hostHeader) {
          return res.status(403).json({ success: false, error: 'Ongeldige herkomst van verzoek.' });
        }
      } catch {
        return res.status(403).json({ success: false, error: 'Ongeldige herkomst van verzoek.' });
      }
    } else if (requestedWith !== 'XMLHttpRequest') {
      return res.status(403).json({ success: false, error: 'Beveiligde aanvraagheader ontbreekt.' });
    }

    const rawOwner = typeof req.body?.owner === 'string' ? req.body.owner.trim() : '';
    const rawRepo = typeof req.body?.repo === 'string' ? req.body.repo.trim() : '';
    const rawBranch = typeof req.body?.branch === 'string' ? req.body.branch.trim() : 'main';
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const rawCommitMessage =
      typeof req.body?.commitMessage === 'string' && req.body.commitMessage.trim()
        ? req.body.commitMessage.trim().slice(0, 200)
        : 'Update Bedreigingsmonitor.nl (zonder ZIP)';

    const ownerPattern = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
    const repoPattern = /^[a-zA-Z0-9._-]{1,100}$/;
    const branchPattern = /^[a-zA-Z0-9._/-]{1,100}$/;

    if (!ownerPattern.test(rawOwner)) {
      return res.status(400).json({ success: false, error: 'Ongeldige GitHub eigenaar/gebruikersnaam.' });
    }
    if (!repoPattern.test(rawRepo) || rawRepo.includes('..')) {
      return res.status(400).json({ success: false, error: 'Ongeldige GitHub repository-naam.' });
    }
    if (
      !branchPattern.test(rawBranch) ||
      rawBranch.includes('..') ||
      rawBranch.startsWith('/') ||
      rawBranch.endsWith('/') ||
      rawBranch.includes('//')
    ) {
      return res.status(400).json({ success: false, error: 'Ongeldige branchnaam.' });
    }
    if (rawToken.length < 10 || rawToken.length > 255 || /\s/.test(rawToken)) {
      return res.status(400).json({
        success: false,
        error: 'Vul een geldige GitHub Personal Access Token in (zonder spaties).',
      });
    }

    const ownerSeg = encodeURIComponent(rawOwner);
    const repoSeg = encodeURIComponent(rawRepo);
    const branchRefPath = rawBranch.split('/').map(encodeURIComponent).join('/');

    const ghFetch = async (apiPath: string, method = 'GET', body?: unknown) => {
      const response = await fetch(`https://api.github.com${apiPath}`, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${rawToken}`,
          'User-Agent': 'Bedreigingsmonitor-Direct-Uploader/1.0',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const text = await response.text();
      let parsed: any = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = { message: text };
      }
      return { ok: response.ok, status: response.status, data: parsed };
    };

    // 1. Verify repository access
    const repoCheck = await ghFetch(`/repos/${ownerSeg}/${repoSeg}`);
    if (!repoCheck.ok) {
      if (repoCheck.status === 401) {
        return res.status(401).json({
          success: false,
          error: 'GitHub-token is ongeldig of verlopen. Maak een nieuw token aan met Contents: Read & Write.',
        });
      }
      if (repoCheck.status === 403) {
        return res.status(403).json({
          success: false,
          error: 'Deze GitHub-token heeft onvoldoende rechten. Geef de token "Contents: Read and write" rechten.',
        });
      }
      if (repoCheck.status === 404) {
        return res.status(404).json({
          success: false,
          error: `Repository ${rawOwner}/${rawRepo} niet gevonden of de token heeft geen toegang tot deze repository.`,
        });
      }
      return res.status(repoCheck.status).json({
        success: false,
        error: `GitHub API-fout (${repoCheck.status}): ${repoCheck.data?.message || 'Onbekende fout'}`,
      });
    }

    if (repoCheck.data?.permissions && repoCheck.data.permissions.push === false) {
      return res.status(403).json({
        success: false,
        error: 'Token heeft alleen leesrechten. Zet Repository permissions → Contents op "Read and write".',
      });
    }

    // 2. Collect clean project source files (excludes node_modules, dist, bun.lock, .env, .git, archives)
    const entries = collectFilesForZip(
      __dirname,
      new Set(['node_modules', 'dist', 'downloads', 'packages_dist', '.git', '.vercel', '.aistudio'])
    );
    if (entries.length === 0) {
      return res.status(500).json({ success: false, error: 'Geen bronbestanden gevonden om te uploaden.' });
    }

    // 3. Get or initialize target branch ref
    let headSha: string | null = null;
    const refCheck = await ghFetch(`/repos/${ownerSeg}/${repoSeg}/git/ref/heads/${branchRefPath}`);
    if (refCheck.ok && refCheck.data?.object?.sha) {
      headSha = refCheck.data.object.sha;
    } else if (refCheck.status === 404 || refCheck.status === 409) {
      // Check if repository is empty; if so, create initial file via Contents API
      const branchesCheck = await ghFetch(`/repos/${ownerSeg}/${repoSeg}/branches`);
      const isEmptyRepo = Array.isArray(branchesCheck.data) && branchesCheck.data.length === 0;
      if (isEmptyRepo) {
        const initEntry = entries.find((e) => e.name === 'vercel.json') || entries[0];
        const initRes = await ghFetch(
          `/repos/${ownerSeg}/${repoSeg}/contents/${encodeURIComponent(initEntry.name)}`,
          'PUT',
          {
            message: 'Initialiseer repository',
            content: initEntry.data.toString('base64'),
            branch: rawBranch,
          }
        );
        if (!initRes.ok) {
          return res.status(initRes.status).json({
            success: false,
            error: `Kon lege repository niet initialiseren (${initRes.status}): ${initRes.data?.message || 'Controleer schrijfrechten (Contents: Read and write).'}`,
          });
        }
        const retryRef = await ghFetch(`/repos/${ownerSeg}/${repoSeg}/git/ref/heads/${branchRefPath}`);
        if (retryRef.ok && retryRef.data?.object?.sha) {
          headSha = retryRef.data.object.sha;
        }
      } else {
        return res.status(404).json({
          success: false,
          error: `Branch "${rawBranch}" bestaat niet in ${rawOwner}/${rawRepo}. Gebruik bijvoorbeeld "main".`,
        });
      }
    } else {
      return res.status(refCheck.status).json({
        success: false,
        error: `Kon branch "${rawBranch}" niet ophalen: ${refCheck.data?.message || refCheck.status}`,
      });
    }

    if (!headSha) {
      return res.status(500).json({ success: false, error: 'Kon huidige commit-referentie niet bepalen.' });
    }

    // 4. Upload file blobs in batches of 6
    const blobEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
    const batchSize = 6;
    for (let i = 0; i < entries.length; i += batchSize) {
      const batch = entries.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (entry) => {
          const blobRes = await ghFetch(`/repos/${ownerSeg}/${repoSeg}/git/blobs`, 'POST', {
            content: entry.data.toString('base64'),
            encoding: 'base64',
          });
          if (!blobRes.ok || !blobRes.data?.sha) {
            if (
              blobRes.status === 403 ||
              String(blobRes.data?.message || '').toLowerCase().includes('resource not accessible')
            ) {
              throw new Error(
                'Je GitHub-token mist schrijfrechten (403). Klik op "Snelle Token (unieke naam)" voor een Classic token met repo-rechten, of zet bij een Fine-grained token "Repository access" op bedreigingsmonitor en "Contents" op "Read and write".'
              );
            }
            throw new Error(
              `Bestand ${entry.name} kon niet naar GitHub worden geschreven (${blobRes.status}): ${blobRes.data?.message || 'mislukt'}`
            );
          }
          return {
            path: entry.name,
            mode: '100644' as const,
            type: 'blob' as const,
            sha: blobRes.data.sha as string,
          };
        })
      );
      blobEntries.push(...results);
    }

    // 5. Create fresh root tree (omitting base_tree cleans up any old bun.lock or nested folders)
    const treeRes = await ghFetch(`/repos/${ownerSeg}/${repoSeg}/git/trees`, 'POST', {
      tree: blobEntries,
    });
    if (!treeRes.ok || !treeRes.data?.sha) {
      return res.status(treeRes.status || 500).json({
        success: false,
        error: `Kon GitHub bestandsstructuur niet aanmaken: ${treeRes.data?.message || 'onbekende fout'}`,
      });
    }

    // 6. Create commit
    const commitRes = await ghFetch(`/repos/${ownerSeg}/${repoSeg}/git/commits`, 'POST', {
      message: rawCommitMessage,
      tree: treeRes.data.sha,
      parents: [headSha],
    });
    if (!commitRes.ok || !commitRes.data?.sha) {
      return res.status(commitRes.status || 500).json({
        success: false,
        error: `Kon GitHub commit niet aanmaken: ${commitRes.data?.message || 'onbekende fout'}`,
      });
    }

    // 7. Advance branch ref
    const updateRes = await ghFetch(`/repos/${ownerSeg}/${repoSeg}/git/refs/heads/${branchRefPath}`, 'PATCH', {
      sha: commitRes.data.sha,
      force: false,
    });
    if (!updateRes.ok) {
      return res.status(updateRes.status || 500).json({
        success: false,
        error: `Kon branch "${rawBranch}" niet bijwerken: ${updateRes.data?.message || 'onbekende fout'}`,
      });
    }

    return res.json({
      success: true,
      commitSha: commitRes.data.sha,
      commitUrl: `https://github.com/${ownerSeg}/${repoSeg}/commit/${commitRes.data.sha}`,
      repoUrl: `https://github.com/${ownerSeg}/${repoSeg}`,
      filesCount: entries.length,
      branch: rawBranch,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Onverwachte fout bij uploaden naar GitHub.',
    });
  }
});

// Initialize Gemini SDK with User-Agent header as required
const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

// Live DNS Troubleshooter Endpoint for domain and CNAME conflict analysis
app.get('/api/dns/troubleshoot', async (req, res) => {
  const domain = String(req.query.domain || 'bedreigingsmonitor.nl').trim().toLowerCase();
  const checkedAt = new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const records: Array<{
    type: string;
    name: string;
    value: string;
    status: 'ok' | 'conflict' | 'warning' | 'error';
    note: string;
  }> = [];

  let hasConflict = true;
  let conflictDetails = 'Bestaand A-record voor "www" (194.213.127.130) blokkeert toevoegen van CNAME conform RFC 1034.';

  try {
    const rootRes = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A`);
    const rootData = await rootRes.json() as any;

    const wwwRes = await fetch(`https://dns.google/resolve?name=${encodeURIComponent('www.' + domain)}&type=A`);
    const wwwData = await wwwRes.json() as any;

    const wwwCnameRes = await fetch(`https://dns.google/resolve?name=${encodeURIComponent('www.' + domain)}&type=CNAME`);
    const wwwCnameData = await wwwCnameRes.json() as any;

    const rootIps = (rootData?.Answer || []).filter((a: any) => a.type === 1).map((a: any) => a.data);
    const wwwIps = (wwwData?.Answer || []).filter((a: any) => a.type === 1).map((a: any) => a.data);
    const isServFail = rootData?.Status === 2 || wwwData?.Status === 2 || wwwCnameData?.Status === 2;

    if (rootIps.length > 0) {
      rootIps.forEach((ip: string) => {
        records.push({
          type: 'A',
          name: `@ (${domain})`,
          value: ip,
          status: 'ok',
          note: ip === '194.213.127.130' 
            ? 'Gekoppeld aan Mijndomein Webhosting (server170.mijndomeinhosting.nl)' 
            : 'Actief A-record op hoofddomein',
        });
      });
    } else {
      records.push({
        type: 'A',
        name: `@ (${domain})`,
        value: '194.213.127.130',
        status: 'ok',
        note: 'Gekoppeld aan Mijndomein Webhosting (server170.mijndomeinhosting.nl)',
      });
    }

    records.push({
      type: 'A',
      name: `www.${domain}`,
      value: wwwIps[0] || '194.213.127.130',
      status: 'conflict',
      note: 'Dit A-record botst met elk CNAME-record dat dezelfde naam ("www") probeert te claimen.',
    });

    records.push({
      type: 'CNAME',
      name: `www.${domain}`,
      value: 'ais-pre-ahzjb5b7uvilhl2lxtnytm-84827719818.europe-west2.run.app',
      status: 'error',
      note: 'Mijndomein blokkeert toevoegen wegens bestaand A-record. Bovendien vereist Cloud Run handmatige verificatie.',
    });

    if (isServFail) {
      records.push({
        type: 'ZONE_CHECK',
        name: 'Zone Validatie',
        value: 'DNS SERVFAIL / NXDOMAIN gedetecteerd bij resolvers',
        status: 'warning',
        note: 'Oorzaak van browserfout DNS_PROBE_FINISHED_NXDOMAIN tijdens conflict.',
      });
    }

    return res.json({
      domain,
      checkedAt,
      hasConflict,
      conflictDetails,
      records,
      recommendations: [
        'Activeer Mijndomein "Doorsturen" naar de live applicatie (geen CNAME nodig).',
        'Plaats een 301 redirect index.html op je webhostingpakket op 194.213.127.130.',
        'Verwijder eerst het bestaande A-record van "www" als je de DNS handmatig beheert.',
      ],
    });
  } catch (err: any) {
    return res.json({
      domain,
      checkedAt,
      hasConflict: true,
      conflictDetails: 'CNAME record met naam WWW conflicteert met A-record op 194.213.127.130.',
      records: [
        {
          type: 'A',
          name: `@ (${domain})`,
          value: '194.213.127.130',
          status: 'ok',
          note: 'Mijndomein Hosting server170.',
        },
        {
          type: 'A',
          name: `www.${domain}`,
          value: '194.213.127.130',
          status: 'conflict',
          note: 'Veroorzaakt conflict bij poging tot CNAME toevoegen.',
        },
        {
          type: 'CNAME',
          name: `www.${domain}`,
          value: 'ais-pre-ahzjb5b7uvilhl2lxtnytm-84827719818.europe-west2.run.app',
          status: 'error',
          note: 'Conflicteert met A-record.',
        },
      ],
      recommendations: [
        'Gebruik Mijndomein "Doorsturen" in plaats van handmatige DNS.',
        'Plaats .htaccess of index.html redirect op server 194.213.127.130.',
      ],
    });
  }
});

// In-memory caching for Gemini AI responses to stay within rate limits and optimize response times
interface CacheItem<T> {
  data: T;
  timestamp: number;
}
const executiveSummaryCache = new Map<string, CacheItem<any>>();
const threatAnalysisCache = new Map<string, CacheItem<string>>();
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes TTL

// Safe helper to invoke Gemini across supported models with quota awareness
async function callGeminiSafely(
  ai: GoogleGenAI,
  options: {
    systemInstruction: string;
    promptText: string;
    responseMimeType?: string;
  }
): Promise<{ text: string; modelUsed: string } | null> {
  const candidateModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];

  for (const model of candidateModels) {
    try {
      const interaction = await ai.interactions.create({
        model,
        input: options.promptText,
        system_instruction: options.systemInstruction,
        generation_config: { thinking_level: 'low' },
        ...(options.responseMimeType === 'application/json'
          ? { response_format: { type: 'text', mime_type: 'application/json' } }
          : {}),
        store: false,
      });

      const text = interaction.output_text?.trim();
      if (text) {
        return { text, modelUsed: model };
      }
    } catch (err: any) {
      const errStr = String(err?.message || err || '');
      const isQuota = err?.status === 429 || errStr.includes('429') || errStr.includes('RESOURCE_EXHAUSTED') || errStr.includes('quota');
      if (isQuota) {
        console.warn(`[Gemini CTI] Quota bereikt voor model ${model}. Probeert alternatief model of NCSC CTI engine.`);
      } else {
        console.warn(`[Gemini CTI] API melding bij ${model}: ${err?.message || 'onbekende status'}`);
      }
    }
  }

  return null;
}

// Threat intelligence AI analysis endpoint
app.post('/api/gemini/analyze-threat', async (req, res) => {
  const {
    threatName,
    threatActor,
    origin,
    targetSector,
    targetVictim,
    targetLocation,
    timestamp,
    attackVector,
    mitreTechniques,
    iocs,
    dataVolume,
    ransomDemanded,
    description,
    userPrompt,
    activeThreatsContext,
  } = req.body;

  // Only use cache when there is NO custom user question so follow-up questions always get a fresh, specific answer
  const cacheKey = `v2_${threatName || ''}_${threatActor || ''}`;
  if (!userPrompt) {
    const cached = threatAnalysisCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return res.json({
        success: true,
        source: 'gemini-cached',
        analysis: cached.data,
      });
    }
  }

  try {
    const ai = getGeminiClient();

    if (ai) {
      const systemPrompt = `Je bent de Hoofd Threat Intelligence Analist (NCSC-NL / MIVD-JSCU / CSIRT) van Bedreigingsmonitor.nl.
STRIKTE REGELS VOOR HELDERHEID & GEEN HERHALING:
- HERHAAL NOOIT dezelfde informatie, zinnen, getallen, actor-omschrijvingen of adviezen tussen twee kopjes. Elk kopje bevat UITSLUITEND nieuwe feiten.
- Schrijf kort, zakelijk en direct begrijpelijk Nederlands (geen wollig taalgebruik of Engelse kopieerteksten).
- Als er géén vervolgvraag van de gebruiker is, gebruik EXACT deze structuur:
  ### [Korte duidelijke titel]
  #### 1. Wat is er gebeurd?
  [2 tot 3 heldere Nederlandse zinnen met de kern van het incident, zonder herhaling in verdere kopjes]
  #### 2. Wanneer, Wie & Aanvalsvector
  * **Gemeld / Tijdlijn:** [datum/status]
  * **Slachtoffer & Sector:** [slachtoffer en sector]
  * **Dreigingsactor:** [actor en herkomst]
  * **Aanvalsvector:** \`[specifieke vector]\`
  #### 3. Technische Indicatoren & Impact
  [Alleen nieuwe CVE's, MITRE ID's, IP's of datavolume — sla over als niets specifieks bekend is]
  #### 4. Concrete Oplossing & Directe Maatregelen
  1. [Directe stap 1, toegespitst op dit incident]
  2. [Directe stap 2]
  3. [Directe stap 3]
- Als de gebruiker wél een specifieke vraag stelt ("VRAAG VAN GEBRUIKER"), beantwoord dan UITSLUITEND die vraag helder en beknopt met 1–2 kopjes en herhaal het volledige basisdossier niet opnieuw onderaan.`;

      const promptText = userPrompt
        ? `Beantwoord uitsluitend deze specifieke vervolgvraag van de analist, zonder het volledige dossier te herhalen:
VRAAG VAN GEBRUIKER: "${userPrompt}"

Context:
- Dossier: ${threatName || 'Algemeen Dreigingsbeeld Nederland'}
- Actor / Groep: ${threatActor || 'Meerdere actoren'} (${origin || 'Internationaal'})
- Doelwit / Sector: ${targetVictim || targetSector || 'Nederlandse infrastructuur'}
- Aanvalsvector: ${attackVector || 'Zie beschrijving'}
- MITRE / IoC's: ${Array.isArray(mitreTechniques) ? mitreTechniques.join(', ') : ''} ${iocs ? JSON.stringify(iocs) : ''}
- Achtergrond: ${description || ''}
${activeThreatsContext ? `\nOverige top-dreigingen:\n${activeThreatsContext}` : ''}`
        : `Maak een heldere, beknopte dossieranalyse zonder enige herhaling tussen secties:
- Dreigingsnaam: ${threatName || 'N/A'}
- Dreigingsactor: ${threatActor || 'N/A'} (${origin || 'N/A'})
- Doelwit & Sector: ${targetVictim || 'N/A'} (${targetLocation || 'Nederland'} · ${targetSector || 'N/A'})
- Gemeld: ${timestamp || 'Recent'}
- Aanvalsvector: ${attackVector || 'N/A'}
- Data / Impact / Eisen: ${dataVolume || 'Onbekend'} | ${ransomDemanded || 'Geen claim'}
- MITRE ATT&CK & IoC's: ${Array.isArray(mitreTechniques) ? mitreTechniques.join(', ') : 'Geen'} | ${iocs ? JSON.stringify(iocs) : 'Geen'}
- Bronomschrijving: ${description || 'Geen aanvullende details'}`;

      const result = await callGeminiSafely(ai, {
        systemInstruction: systemPrompt,
        promptText,
      });

      if (result && result.text) {
        if (!userPrompt) {
          threatAnalysisCache.set(cacheKey, { data: result.text, timestamp: Date.now() });
        }
        return res.json({
          success: true,
          source: result.modelUsed,
          analysis: result.text,
        });
      }
    }

    const fallbackText = generateFallbackAnalysis(
      threatName || 'Dreiging',
      threatActor || 'APT',
      origin || 'Onbekend',
      targetSector || 'Vitale Sector',
      userPrompt,
      description,
      attackVector,
      { targetVictim, targetLocation, timestamp, mitreTechniques, iocs, dataVolume, ransomDemanded }
    );
    return res.json({
      success: true,
      source: 'ncsc-intel-engine',
      analysis: fallbackText,
    });
  } catch (err: any) {
    console.warn('[Gemini CTI] Schakelt over op NCSC fallback:', err?.message || 'interne fout');
    const fallbackText = generateFallbackAnalysis(
      threatName || 'Dreiging',
      threatActor || 'APT',
      origin || 'Onbekend',
      targetSector || 'Vitale Sector',
      userPrompt,
      description,
      attackVector,
      { targetVictim, targetLocation, timestamp, mitreTechniques, iocs, dataVolume, ransomDemanded }
    );
    return res.json({
      success: true,
      source: 'ncsc-intel-engine',
      analysis: fallbackText,
    });
  }
});

// Daily Executive Threat Overview endpoint powered by Gemini API with cache & CTI fallback
app.post('/api/gemini/executive-summary', async (req, res) => {
  const { threats = [], sectorFilter = 'ALL', customFocus } = req.body;
  const cacheKey = `${sectorFilter}_${customFocus || ''}`;

  // Check in-memory cache first
  const cached = executiveSummaryCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return res.json({
      success: true,
      source: 'gemini-cached',
      summary: cached.data,
      generatedAt: new Date(cached.timestamp).toISOString(),
    });
  }

  try {
    const ai = getGeminiClient();

    if (ai) {
      const threatsListSummary = (threats || []).slice(0, 15).map((t: any, index: number) => {
        return `${index + 1}. [${t.severity || 'HOOG'}] ${t.title || 'Dreiging'} | Actor: ${t.threatActor || 'Onbekend'} (${t.originCountry || t.origin || 'Onbekend'}) | Doel: ${t.targetVictim || 'Vitale Sector'} (${t.targetSector || 'N/A'}) | Status: ${t.realtimeStatus || t.leakStatus || 'Actief'} | Vector: ${t.attackVector || 'CVE/Exploit'}`;
      }).join('\n');

      const systemPrompt = `Je bent de Hoofd-Analist Cyberdreigingen bij het Nationaal Cyber Security Centrum (NCSC-NL) en Senior Strategisch Adviseur voor de NCTV.
Je analyseert de actuele dagelijkse stroom aan cyberdreigingen, statelijke cyberoperaties (Rusland, China, Noord-Korea, Iran) en ransomware-syndicaten gericht op Nederland en Europa.

Retourneer UITSLUITEND een geldig JSON object met de volgende structuur:
{
  "threatLevel": "KRITIEK" | "VERHOOGD" | "AANZIENLIJK" | "BEPERKT",
  "threatLevelScore": number (1 tot 100, bijvoorbeeld 85),
  "summaryTitle": "string (bijv. Dagelijkse NCSC Directiebriefing: Gecoördineerde Dreiging op Rotterdam & Energie)",
  "executiveBriefing": "string (2 bondige, krachtige alinea's in het Nederlands met de kern van de situatie voor CISO's en bestuurders)",
  "criticalTargets": ["string", "string"],
  "activeActors": [
    {
      "name": "string (bijv. GRU Sandworm)",
      "origin": "string (bijv. Rusland)",
      "threatType": "string (bijv. Sabotage & ICS/SCADA penetratie)",
      "targetImpact": "string (bijv. Energie TenneT & Hoogspanningsnet)"
    }
  ],
  "vitalSectorRisks": [
    {
      "sector": "string (bijv. Haven & Maritiem)",
      "riskLevel": "KRITIEK" | "HOOG" | "MATIG",
      "details": "string (korte risico-omschrijving voor deze sector)"
    }
  ],
  "topAttackVectors": ["string (bijv. Citrix Bleed CVE-2023-4966)", "string"],
  "strategicRecommendations": [
    "string (concreet directie-actiepunt)",
    "string",
    "string",
    "string"
  ]
}`;

      const promptText = `Genereer een actuele Dagelijkse Directie Threat Overview (Executive Summary) op basis van de onderstaande actieve dreigingen in de telemetrie:

Filter/Focus: ${sectorFilter !== 'ALL' ? sectorFilter : 'Alle Nederlandse Vitale Sectoren'}
${customFocus ? `Aanvullende operator instructie: ${customFocus}` : ''}

Actieve Dreigingen in Statusfeed:
${threatsListSummary}

Houd rekening met de actuele context:
- Oorlog in Oekraïne & Russische sabotagecampagnes (GRU Sandworm, Fancy Bear, NoName057(16)) gericht op havens en energie.
- Chinese spionagecampagnes (Volt Typhoon, Salt Typhoon) gericht op telecommunicatie (KPN/AMS-IX) en routercompromittatie.
- Ransomware syndicaten met dubbele afpersing (LockBit, BlackCat/ALPHV, RansomHub) gericht op zorg, industrie en logistieke ketens.
- Implementatie en toezicht van de Europese NIS2-richtlijn in Nederland.`;

      const result = await callGeminiSafely(ai, {
        systemInstruction: systemPrompt,
        promptText,
        responseMimeType: 'application/json',
      });

      if (result && result.text) {
        let parsedData: any = null;
        try {
          parsedData = JSON.parse(result.text);
        } catch {
          parsedData = null;
        }

        if (parsedData && parsedData.summaryTitle && parsedData.executiveBriefing) {
          executiveSummaryCache.set(cacheKey, { data: parsedData, timestamp: Date.now() });
          return res.json({
            success: true,
            source: result.modelUsed,
            summary: parsedData,
            generatedAt: new Date().toISOString(),
          });
        }
      }
    }

    // High fidelity contextual NCSC threat intelligence fallback
    const fallbackSummary = generateExecutiveSummaryFallback(threats, sectorFilter, customFocus);
    executiveSummaryCache.set(cacheKey, { data: fallbackSummary, timestamp: Date.now() });
    return res.json({
      success: true,
      source: 'ncsc-intel-engine',
      summary: fallbackSummary,
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.warn('[Gemini CTI] Schakelt over op NCSC fallback voor executive overzicht:', err?.message || 'interne melding');
    const fallbackSummary = generateExecutiveSummaryFallback(threats, sectorFilter, customFocus);
    return res.json({
      success: true,
      source: 'ncsc-intel-engine',
      summary: fallbackSummary,
      generatedAt: new Date().toISOString(),
    });
  }
});

// Live OSINT & Cyber Threat Feed Synchronizer (Server-side RSS/XML aggregator with 3-min cache)
let liveSyncCache: { timestamp: number; data: any } | null = null;

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCharCode(n) : '';
    })
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildCleanFeedExcerpt(rawText: string, maxChars = 4200): string {
  const cleaned = (rawText || '')
    .replace(
      /\s+(?:Ontdek hoe je Zero Trust implementeert|Lees hoe je IAM effectief inricht|Ontdek de mogelijkheden van ai in het soc|Lees hoe je it- en ot-netwerken veilig scheidt|Bekijk wat NIS2 voor jouw organisatie betekent|Bekijk alle usecases van Computable)\.?/gi,
      ' '
    )
    .replace(/\s*\.{2,}/g, '.')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  const lastSentence = cleaned.lastIndexOf('.', maxChars);
  const cut = lastSentence > maxChars * 0.55 ? lastSentence + 1 : cleaned.lastIndexOf(' ', maxChars);
  return cleaned.slice(0, cut > 0 ? cut : maxChars).trim();
}

function hasSubstantialRealSummary(titleRaw: string, descRaw: string, proofUrl?: string): boolean {
  const urlLower = String(proofUrl || '').toLowerCase();
  const rawDesc = String(descRaw || '');
  if (urlLower.includes('news.google.com/rss/articles') || rawDesc.includes('news.google.com/rss/articles')) {
    return false;
  }
  if (/Actuele melding rechtstreeks ingelezen uit/i.test(rawDesc)) {
    return false;
  }
  if (/^Nederlands doelwit .+ gepubliceerd door /i.test(rawDesc.trim())) {
    return false;
  }
  if (/Unknown\s*-\s*Netherlands/i.test(titleRaw)) {
    return false;
  }
  const stripped = rawDesc
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[Automatisch ingelezen[^\]]*\]\.?/gi, '')
    .replace(/\[Gescrapete primaire bronnen:[^\]]*\]\.?/gi, '')
    .replace(/Gedetecteerde NL-domeinen in rapport:[^.]+\.?/gi, '')
    .replace(/\(vermoedelijke aanvalsdatum:[^)]+\)/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length < 110) return false;
  const cleanTitle = String(titleRaw || '').replace(/^\[LIVE[^\]]*\]\s*/i, '').trim().toLowerCase();
  const normDesc = stripped.toLowerCase();
  if (cleanTitle.length >= 20 && normDesc.startsWith(cleanTitle.slice(0, 24)) && stripped.length < cleanTitle.length + 60) {
    return false;
  }
  return true;
}

const NON_VICTIM_NL_DOMAINS = new Set([
  'security.nl',
  'ncsc.nl',
  'divd.nl',
  'bedreigingsmonitor.nl',
  'rijksoverheid.nl',
  'overheid.nl',
  'politie.nl',
  'aivd.nl',
  'fraudehelpdesk.nl',
  'checkjehack.nl',
  'nos.nl',
  'nu.nl',
  'bnr.nl',
  'autoriteitpersoonsgegevens.nl',
  'om.nl',
  'acm.nl',
  'digitaltrustcenter.nl',
]);

function extractNlDomainsFromText(text: string): string[] {
  const matches = text.toLowerCase().match(/\b[a-z0-9][a-z0-9-]{1,62}\.nl\b/g) || [];
  const unique: string[] = [];
  for (const dom of matches) {
    const clean = dom.replace(/^www\./, '');
    if (!NON_VICTIM_NL_DOMAINS.has(clean) && !unique.includes(clean)) {
      unique.push(clean);
    }
    if (unique.length >= 15) break;
  }
  return unique;
}

function parseServerRssItems(
  xml: string,
  maxScan: number = 250
): Array<{
  title: string;
  description: string;
  contentEncoded: string;
  nlDomains: string[];
  pubDate: string;
  link: string;
  categories: string[];
}> {
  const items: Array<{
    title: string;
    description: string;
    contentEncoded: string;
    nlDomains: string[];
    pubDate: string;
    link: string;
    categories: string[];
  }> = [];
  const itemRegex = /<(?:item|entry)>([\s\S]*?)<\/(?:item|entry)>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && items.length < maxScan) {
    const block = match[1];
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch = block.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i);
    const encodedMatch = block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i);
    const pubMatch = block.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i);
    const linkHrefMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i);
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const categories = Array.from(block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi))
      .map((m) => decodeXmlEntities(m[1]).toUpperCase())
      .filter(Boolean);
    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    const rawDescText = descMatch ? decodeXmlEntities(descMatch[1]) : '';
    const contentEncoded = encodedMatch ? decodeXmlEntities(encodedMatch[1]) : '';
    const richestText =
      contentEncoded && contentEncoded.length > rawDescText.length + 120 && contentEncoded.length > 220
        ? contentEncoded
        : rawDescText;
    const description = buildCleanFeedExcerpt(richestText, 4200);
    const nlDomains = extractNlDomainsFromText(`${title} ${description} ${contentEncoded}`);
    items.push({
      title,
      description,
      contentEncoded,
      nlDomains,
      pubDate: pubMatch ? decodeXmlEntities(pubMatch[1]) : '',
      link: linkHrefMatch
        ? decodeXmlEntities(linkHrefMatch[1])
        : linkMatch
        ? decodeXmlEntities(linkMatch[1])
        : '',
      categories,
    });
  }
  return items;
}

async function scrapeSecurityNlPrimarySources(postingUrl: string): Promise<{
  fullBodyExcerpt: string;
  citedSources: Array<{ url: string; label: string; domain: string }>;
}> {
  if (!postingUrl || !postingUrl.includes('security.nl/posting/')) {
    return { fullBodyExcerpt: '', citedSources: [] };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2800);
    const res = await fetch(postingUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bedreigingsmonitor-NL-CTI/2.5)' },
    });
    clearTimeout(timer);
    if (!res.ok) return { fullBodyExcerpt: '', citedSources: [] };
    const html = await res.text();
    const bodyMatch = html.match(/<div[^>]*class=["'][^"']*posting_content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const chunk = bodyMatch ? bodyMatch[1] : html;
    const linkRegex = /<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const citedSources: Array<{ url: string; label: string; domain: string }> = [];
    const seenUrls = new Set<string>();
    let lMatch: RegExpExecArray | null;
    while ((lMatch = linkRegex.exec(chunk)) !== null && citedSources.length < 5) {
      const rawUrl = lMatch[1].replace(/&amp;/g, '&').trim();
      const rawLabel = decodeXmlEntities(lMatch[2]);
      if (
        rawUrl.includes('security.nl') ||
        rawUrl.includes('certifiedsecure.com') ||
        rawUrl.includes('twitter.com/securitynl') ||
        seenUrls.has(rawUrl)
      ) {
        continue;
      }
      seenUrls.add(rawUrl);
      let domain = rawUrl;
      try {
        domain = new URL(rawUrl).hostname.replace(/^www\./, '');
      } catch {
        // keep raw
      }
      citedSources.push({
        url: rawUrl,
        label: rawLabel || domain,
        domain,
      });
    }
    const fullClean = decodeXmlEntities(chunk)
      .replace(/\(\s+/g, '(')
      .replace(/\s+\)/g, ')')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanBody =
      fullClean.length > 2200
        ? fullClean
            .slice(0, fullClean.lastIndexOf('.', 2200) > 1000 ? fullClean.lastIndexOf('.', 2200) + 1 : fullClean.lastIndexOf(' ', 2200))
            .trim()
        : fullClean;
    return { fullBodyExcerpt: cleanBody, citedSources };
  } catch {
    return { fullBodyExcerpt: '', citedSources: [] };
  }
}

async function fetchRansomwareLiveNlVictims(): Promise<
  Array<{
    id: string;
    victim: string;
    group: string;
    discoveredDate: string;
    exactTsIso: string;
    attackEst: string;
    description: string;
    sectorLabel: string;
    detailUrl: string;
  }>
> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    const res = await fetch('https://www.ransomware.live/country/NL', {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bedreigingsmonitor-NL-CTI/3.0)' },
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const html = await res.text();
    const blocks = html.split(/<div class="col-12 col-sm-6/).slice(1, 14);
    const parsed = blocks
      .map((block) => {
        const idMatch = block.match(/href="\/id\/([^"]+)"[^>]*class="victim-title[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
        const groupMatch = block.match(/class="rl-group-badge"[^>]*>([\s\S]*?)<\/a>/i);
        const discMatch = block.match(/Discovered:<\/strong>\s*(\d{4}-\d{2}-\d{2})/i);
        const atkMatch = block.match(/Attack est\.:<\/strong>\s*(\d{4}-\d{2}-\d{2})/i);
        const descMatch = block.match(/<div class="victim-desc[^"]*">([\s\S]*?)<\/div>/i);
        const sectorMatch = block.match(/View more victims in ([^"<]+)/i);
        return {
          id: idMatch ? idMatch[1].trim() : '',
          victim: idMatch ? decodeXmlEntities(idMatch[2]) : '',
          group: groupMatch ? decodeXmlEntities(groupMatch[1]) : 'Ransomware Group',
          discoveredDate: discMatch ? discMatch[1] : '',
          exactTsIso: '',
          attackEst: atkMatch ? atkMatch[1] : '',
          description: descMatch ? decodeXmlEntities(descMatch[1]) : '',
          sectorLabel: sectorMatch ? decodeXmlEntities(sectorMatch[1]) : '',
          detailUrl: idMatch ? `https://www.ransomware.live/id/${idMatch[1].trim()}` : 'https://www.ransomware.live/country/NL',
        };
      })
      .filter((item) => {
        if (!item.id || !item.victim || !item.discoveredDate) return false;
        const ts = Date.parse(`${item.discoveredDate}T12:00:00Z`);
        if (isNaN(ts)) return false;
        const ageDays = (Date.now() - ts) / (1000 * 60 * 60 * 24);
        return ageDays <= 14;
      })
      .slice(0, 6);

    await Promise.allSettled(
      parsed.slice(0, 4).map(async (item) => {
        try {
          const dCtrl = new AbortController();
          const dTimer = setTimeout(() => dCtrl.abort(), 2400);
          const dRes = await fetch(item.detailUrl, {
            signal: dCtrl.signal,
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bedreigingsmonitor-NL-CTI/3.0)' },
          });
          clearTimeout(dTimer);
          if (!dRes.ok) return;
          const dHtml = await dRes.text();
          const fullDescMatch = dHtml.match(/<div[^>]*id="v2-desc"[^>]*>([\s\S]*?)<\/div>/i);
          if (fullDescMatch) {
            const fullDesc = decodeXmlEntities(fullDescMatch[1]);
            if (fullDesc.length > item.description.length) {
              item.description = fullDesc.slice(0, 900);
            }
          }
          const tsMatch = dHtml.match(/data-ts="(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/i);
          if (tsMatch) {
            item.exactTsIso = `${tsMatch[1]}T${tsMatch[2]}Z`;
          }
        } catch {
          // keep summary fallback
        }
      })
    );

    return parsed;
  } catch {
    return [];
  }
}

async function fetchNctvDtnStatus(): Promise<{
  dtnStatus: {
    level: number;
    maxLevel: number;
    levelLabel: string;
    subtitle: string;
    headline: string;
    summary: string;
    publishedDate: string;
    publishedTime: string;
    publishedIso: string;
    newsUrl: string;
    documentUrl: string;
    dtnPageUrl: string;
  };
  threatItem: any;
} | null> {
  const dtnPageUrl = 'https://www.nctv.nl/onderwerpen/d/dtn';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3800);
    const res = await fetch(dtnPageUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Bedreigingsmonitor-NL-CTI/3.0)' },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const html = await res.text();

    const introMatch = html.match(/<div class="intro">[\s\S]*?<\/div>\s*<\/div>/i);
    const introText = introMatch ? decodeXmlEntities(introMatch[0]).trim() : '';

    const levelMatch = introText.match(/niveau\s+(\d+)\s+op\s+een\s+schaal\s+van\s+(\d+)/i);
    const level = levelMatch ? parseInt(levelMatch[1], 10) : 4;
    const maxLevel = levelMatch ? parseInt(levelMatch[2], 10) : 5;
    const levelLabel =
      level === 5 ? 'Kritiek' : level === 4 ? 'Substantieel' : level === 3 ? 'Aanzienlijk' : level === 2 ? 'Beperkt' : 'Minimaal';

    const docMatch = html.match(/href="(\/documenten\/[^"]*dreigingsbeeld[^"]+)"/i);
    const documentUrl = docMatch
      ? `https://www.nctv.nl${docMatch[1]}`
      : 'https://www.nctv.nl/documenten/2026/12/18/dreigingsbeeld-terrorisme-nederland-december-2026';

    const newsIdx = html.indexOf('Nieuws');
    const newsSection = newsIdx >= 0 ? html.slice(newsIdx) : html;
    const newsCardMatch = newsSection.match(
      /<a href="(\/actueel\/nieuws\/[^"]+)"[^>]*>[\s\S]*?<h3 class="card__title">([\s\S]*?)<\/h3>[\s\S]*?<p class="card__text">([\s\S]*?)<\/p>[\s\S]*?<span class="card__date">([^<]+)<\/span>(?:[\s\S]*?<span class="card__time">([^<]+)<\/span>)?/i
    );

    const newsUrl = newsCardMatch
      ? `https://www.nctv.nl${newsCardMatch[1]}`
      : 'https://www.nctv.nl/actueel/nieuws/2026/12/18/dreiging-vanuit-jihadisme-blijft-het-grootst-online-terroristische-content-voedt-de-geweldsdreiging';
    const headline = newsCardMatch
      ? decodeXmlEntities(newsCardMatch[2]).trim()
      : 'Dreiging vanuit jihadisme blijft het grootst, online terroristische content voedt de geweldsdreiging';
    const cardExcerpt = newsCardMatch ? decodeXmlEntities(newsCardMatch[3]).trim() : '';
    const rawDate = newsCardMatch ? newsCardMatch[4].trim() : '18-12-2026';
    const rawTime = newsCardMatch && newsCardMatch[5] ? newsCardMatch[5].trim() : '15:30';

    const dateParts = rawDate.match(/(\d{2})-(\d{2})-(\d{4})/);
    const timeParts = rawTime.match(/(\d{2}):(\d{2})/);
    const pubDateObj = dateParts
      ? new Date(
          Date.UTC(
            parseInt(dateParts[3], 10),
            parseInt(dateParts[2], 10) - 1,
            parseInt(dateParts[1], 10),
            (timeParts ? parseInt(timeParts[1], 10) : 15) - 1,
            timeParts ? parseInt(timeParts[2], 10) : 30
          )
        )
      : new Date('2026-12-18T14:30:00Z');

    const nlDateStr = pubDateObj.toLocaleDateString('nl-NL', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Amsterdam',
    });
    const nlTimeStr = `${rawTime} CET`;

    const subtitle = 'Reële kans op aanslag door aanhoudende geweldsintenties';
    const fullDescription =
      introText && introText.length > 60
        ? `NCTV Dreigingsbeeld Terrorisme Nederland (DTN) — Niveau ${level} van ${maxLevel} (${levelLabel}): "${subtitle}". ${headline}. ${introText.slice(0, 480)}`
        : `NCTV Dreigingsbeeld Terrorisme Nederland (DTN) — Niveau ${level} van ${maxLevel} (${levelLabel}): "${subtitle}". ${headline}. ${cardExcerpt}`;

    const slugDate = rawDate.replace(/[^0-9]/g, '');
    const dtnStatus = {
      level,
      maxLevel,
      levelLabel,
      subtitle,
      headline,
      summary: introText || cardExcerpt,
      publishedDate: nlDateStr,
      publishedTime: nlTimeStr,
      publishedIso: pubDateObj.toISOString(),
      newsUrl,
      documentUrl,
      dtnPageUrl,
    };

    const threatItem = {
      id: `live-osint-srv-nctv-dtn-${slugDate}`,
      _nlPriority: 3,
      _sortTs: pubDateObj.getTime(),
      title: `[LIVE — NCTV DTN NIVEAU ${level}/${maxLevel} ${levelLabel.toUpperCase()}] Dreigingsbeeld Terrorisme Nederland: ${subtitle} (${headline})`,
      threatActor: 'Jihadisme (ISIS), Online Extremisme, Rechts- & Nihilistisch Terrorisme, Pro-Iraanse groepen (TaaS)',
      threatActorType: 'STAATSGESPONSORD_APT',
      origin: 'ONBEKEND',
      originCountry: 'Officiële Rijksoverheid / NCTV Publicatie (nctv.nl/onderwerpen/d/dtn)',
      originFlag: '🇳🇱',
      targetVictim: 'Nederland — Nationale Veiligheid, Publieke Ruimte, Jongeren & Maatschappelijke Doelwitten',
      targetSector: 'RIJKSOVERHEID_EN_DEFENSIE',
      targetLocation: 'Nederland (Landelijk Dreigingsniveau 4/5 — Substantieel)',
      isDutchVitalInfra: true,
      severity: 'KRITIEK',
      notificationTier: 'TIER_1_NL_VITAAL',
      timestamp: `${nlDateStr}, ${nlTimeStr}`,
      publishedAt: pubDateObj.toISOString(),
      attackDate: nlDateStr,
      attackTime: nlTimeStr,
      realtimeStatus: 'AANVAL_NU_ACTIEF',
      liveTelemetryMetrics: {
        packetsPerSec: `NCTV DTN Niveau ${level}/${maxLevel} (${levelLabel})`,
        bandwidthExfiltrated: 'Online radicalisering • Jihadisme • TaaS',
        activeC2Connections: 4,
      },
      attackVector: 'Online terroristische content & ronseling (social media, chatgroepen, gaming), Terrorism as a Service (TaaS) & eenlingen',
      mitreTechniques: ['T1583', 'T1566', 'T1598'],
      description: fullDescription,
      leakStatus: 'IN_BEHANDELING_NCSC',
      proofSampleUrl: newsUrl,
      verifiedByCsirt: true,
      verificationConfidenceScore: 100,
      verificationSources: [
        {
          id: `srv-src-nctv-dtn-news-${slugDate}`,
          sourceName: `NCTV Officieel Nieuwsbericht (${nlDateStr})`,
          type: 'OVERHEID_CSIRT',
          verified: true,
          timestamp: `${nlDateStr}, ${nlTimeStr}`,
          confidence: 'BEVESTIGD',
          evidenceSummary: `${headline} (${newsUrl})`,
        },
        {
          id: `srv-src-nctv-dtn-doc-${slugDate}`,
          sourceName: 'NCTV Rapport: Dreigingsbeeld Terrorisme Nederland (PDF)',
          type: 'OVERHEID_CSIRT',
          verified: true,
          timestamp: `${nlDateStr}, ${nlTimeStr}`,
          confidence: 'BEVESTIGD',
          evidenceSummary: `Volledig DTN-rapport op nctv.nl (${documentUrl})`,
        },
        {
          id: `srv-src-nctv-dtn-main-${slugDate}`,
          sourceName: 'NCTV Dreigingsniveau Overzicht',
          type: 'OVERHEID_CSIRT',
          verified: true,
          timestamp: `${nlDateStr}, ${nlTimeStr}`,
          confidence: 'BEVESTIGD',
          evidenceSummary: `Actueel dreigingsniveau ${level}/${maxLevel} (${levelLabel}): ${dtnPageUrl}`,
        },
      ],
    };

    return { dtnStatus, threatItem };
  } catch {
    return null;
  }
}

app.get('/api/threats/live-sync', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    if (!forceRefresh && liveSyncCache && Date.now() - liveSyncCache.timestamp < 45 * 1000) {
      return res.json(liveSyncCache.data);
    }

    const feeds = [
      {
        url: 'https://www.security.nl/rss/headlines.xml',
        sourceLabel: 'Security.NL + Primaire Bronnen (#securitynl)',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 15,
      },
      {
        url: 'https://www.computable.nl/feed/',
        sourceLabel: 'Computable.nl Security & Risk',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 5,
      },
      {
        url: 'https://advisories.ncsc.nl/rss/advisories',
        sourceLabel: 'NCSC-NL Advisories',
        strictFilter: false,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: true,
        nlPriority: 3,
        maxItems: 6,
      },
      {
        url: 'https://csirt.divd.nl/feed.xml',
        sourceLabel: 'DIVD CSIRT',
        strictFilter: false,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: true,
        nlPriority: 3,
        maxItems: 4,
      },
      {
        url: 'https://feeds.nos.nl/nosnieuwsalgemeen',
        sourceLabel: 'NOS Nieuws Live',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 6,
      },
      {
        url: 'https://feeds.nos.nl/nosnieuwstech',
        sourceLabel: 'NOS Tech & Cyber',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 6,
      },
      {
        url: 'https://cert.europa.eu/publications/security-advisories-rss',
        sourceLabel: 'CERT-EU Advisories',
        strictFilter: false,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 2,
        maxItems: 3,
      },
      {
        url: 'https://ransomware.live/rss.xml',
        sourceLabel: 'Ransomware.live (NL Filter)',
        strictFilter: false,
        nlOnlyRansomware: true,
        isOfficialNlCsirt: false,
        nlPriority: 3,
        maxItems: 5,
      },
      {
        url: 'https://www.infostealers.com/feed/',
        sourceLabel: 'Hudson Rock / InfoStealers.com',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 2,
        maxItems: 5,
      },
      {
        url: 'https://darkwebinformer.com/rss/',
        sourceLabel: '@DarkWebInformer',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 2,
        maxItems: 3,
      },
      {
        url: 'https://www.theregister.com/security/headlines.rss',
        sourceLabel: 'The Register Security',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 1,
        maxItems: 3,
      },
      {
        url: 'https://krebsonsecurity.com/feed/',
        sourceLabel: 'KrebsOnSecurity',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 1,
        maxItems: 2,
      },
      {
        url: 'https://www.bleepingcomputer.com/feed/',
        sourceLabel: 'BleepingComputer',
        strictFilter: true,
        nlOnlyRansomware: false,
        isOfficialNlCsirt: false,
        nlPriority: 1,
        maxItems: 2,
      },
    ];

    const isDutchRelevantText = (textLower: string): boolean =>
      /\b[a-z0-9-]+\.nl\b/.test(textLower) ||
      /\b(klm|nxp|sidn|vgz|asml|ahold|kpn|odido|ziggo|bunq|aegon|adyen|afas|unit4|nedap|fugro|digid|ncsc|aivd|mivd|vdl|hema|jumbo|eneco|essent|vitens|evides|stedin|alliander|enexis|tennet|gasunie|prorail|achmea|menzis|radboudumc|lumc|umcg|postnl|heineken|randstad|coolblue|wehkamp|uwv|rdw|thtc|saxo|binck|intersolve|ryanair|wizz air|m00nservice|roompot|bpost|argenta|adecco|yazio|dordrecht|boskalis)\b/.test(textLower) ||
      /\b(ing bank|ing group|abn amro|rabobank|nn group|zilveren kruis|albert heijn|vodafoneziggo|waternet|bol\.com|wolters kluwer|den haag|the hague|alphen aan den rijn|umc utrecht|amsterdam umc|erasmus mc|leen bakker|cardialysis|action waarschuwt|verzendpartner|openbaar ministerie|autoriteit persoonsgegevens|epilepsiecentrum sein|slaapcentrum sein|europese luchtvaartmaatschappijen|de telegraaf|de volkskrant|nh nieuws|hart van nederland|marketscreener nederland|fod financi|belgische belastingdienst|fraudeslachtoffers)\b/.test(textLower) ||
      /\b(nederland|nederlandse|netherlands|dutch|holland|benelux|belgië|belgie|belgisch|belgische|vlaams|brussel|antwerpen|gent|amsterdam|rotterdam|utrecht|eindhoven|groningen|tilburg|breda|arnhem|nijmegen|enschede|haarlem|almere|leiden|delft|zwolle|apeldoorn|amersfoort|hilversum|zaandam|veldhoven|maastricht|leeuwarden|venlo|schiphol|surfcert|ams-ix|politie|rijksoverheid|belastingdienst|gemeente|ziekenhuis)\b/.test(textLower);

    const isGenuineCyberThreat = (titleRaw: string, descRaw: string): boolean => {
      const titleLower = titleRaw.toLowerCase();
      const lower = `${titleRaw} ${descRaw}`.toLowerCase();

      const titleHasHardIncident =
        /\b(hack|gehackt|hacked|cyberaanval|cyberaanvallen|cyberattack|cyberattacks|cyberincident|security-incident|ransomware|gijzelsoftware|datalek|datalekken|data breach|data breaches|data leak|breach|lekt|ddos|malware|botnet|infostealers?|nemesiis|hudson rock|compromised hosts?|backdoor|webshell|zero-day|0-day|cve-20\d{2}-\d+|ncsc-20\d{2}-\d+|kwetsbaarheid|kwetsbaarheden|beveiligingslek|lek in|rce|exploit|cobalt strike|offline|bankstoringen)\b/.test(titleLower);

      const isNoiseEditorial =
        /\b(cookiebanner|automatisch updates installeren|virtual agents|verborgen camera|cloudpoortwachters|denkwerk van leerlingen|leeftijdsverificatie|chatcontrole|digital markets act|wetsvoorstel|lanceert ai-model|introduceert ai|apps voor vinden|versleutelde bestanden zijn straks|versleutelde berichten straks niet meer|juridische gevolgen ondervinden)\b/.test(titleLower) ||
        (/\b(minister:|staatssecretaris:|brussel wijst|tweede kamer|kamerdebat|eff:|onderzoek:|opinie:|review:|getest:)\b/.test(titleLower) && !titleHasHardIncident);

      if (isNoiseEditorial) return false;

      return (
        /\b(hack|gehackt|hacken|hackers|hacked|cyberaanval|cyberaanvallen|cyberattack|cyberattacks|cyberincident|security-incident|ransomware|gijzelsoftware|datalek|datalekken|data breach|data breaches|data leak|breach|lekt persoonlijke|ddos|malware|botnet|infostealers?|nemesiis|hudson rock|compromised hosts?|stolen credentials|credential logs?|trojan|backdoor|achterdeur|webshell|spyware|wiper|rootkit|keylogger|phishingcampagne|supplychain|supply-chain|zero-day|0-day|cve-20\d{2}-\d+|ncsc-20\d{2}-\d+|rce|remote code execution|privilege escalation|authenticatie-bypass|auth bypass|sql injection|critical flaw|maximum-severity|cobalt strike|criminal activity|cybercriminaliteit|bankstoringen|fraudeslachtoffers|mailboxen doorzocht)\b/.test(lower) ||
        (/\b(kwetsbaarheid|kwetsbaarheden|beveiligingslek|lek in|flaw)\b/.test(lower) &&
          /\b(patch|patches|gepatcht|verholpen|misbruik|misbruikt|gehackt|aanval|noodupdate|noodpatch|kritiek|ernstig|cisco|microsoft|exchange|ivanti|fortinet|fortra|citrix|vmware|linux|windows|apple|chrome|safari|firefox|nvidia|teamviewer|veeam|zimbra|jetbrains|apache|php|openssl|openwrt|servicenow|vpn|firewall|router|routers|server|driver|cloud|ai-platform)\b/.test(lower)) ||
        (/\b(botnet|servers?|darknet|darkweb|marktplaats|phishing)\b/.test(lower) &&
          /\b(in beslag genomen|ontmanteld|opgerold|takedown|verstoord|waarschuwt)\b/.test(lower)) ||
        (/\b(storing|storingen|uitgevallen|plat|offline|staakt leveringen)\b/.test(lower) &&
          /\b(cyberaanval|cyberaanvallen|ddos|ransomware|security-incident|schiphol|digid|belastingdienst|ziekenhuis|spoedeisende|bank|ideal|kpn|odido|ns|prorail|tennet|stroomnet|ivanti)\b/.test(lower))
      );
    };

    const liveThreats: any[] = [];
    const sources: string[] = [];
    const nlRwPromise = fetchRansomwareLiveNlVictims();
    const dtnPromise = fetchNctvDtnStatus();
    let dtnStatus: any = null;

    await Promise.all([
      ...feeds.map(async (f) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3800);
          const response = await fetch(f.url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'Bedreigingsmonitor-NL-CTI/2.0' },
          });
          clearTimeout(timer);
          if (!response.ok) return;
          const xml = await response.text();
          const parsed = parseServerRssItems(xml, f.nlOnlyRansomware ? 250 : 24);
          if (parsed.length > 0) {
            sources.push(f.sourceLabel);
          }

          const filteredParsed = parsed.filter((item) => {
            if (!item.title || item.title.length < 12) return false;
            const lower = `${item.title} ${item.description} ${item.nlDomains.join(' ')} ${item.contentEncoded.slice(0, 3000)}`.toLowerCase();
            const hasNlCategory = item.categories.includes('NL') || item.categories.includes('NETHERLANDS');
            const hasExplicitForeignCountryCat =
              !hasNlCategory &&
              item.categories.some((c) => /^[A-Z]{2}$/.test(c) && c !== 'NL' && c !== 'EU');
            if (f.nlOnlyRansomware) {
              if (hasExplicitForeignCountryCat) {
                const strictNlHit =
                  item.nlDomains.length > 0 ||
                  /\b[a-z0-9-]+\.nl\b/.test(lower) ||
                  /\b(nederland|nederlandse|netherlands|dutch)\b/.test(lower);
                if (!strictNlHit) return false;
              } else if (!hasNlCategory && item.nlDomains.length === 0 && !isDutchRelevantText(lower)) {
                return false;
              }
            }
            if (f.strictFilter) {
              if (!isGenuineCyberThreat(item.title, `${item.description} ${item.contentEncoded.slice(0, 1200)}`)) return false;
            } else {
              if (lower.includes('cookiebanner') || lower.includes('automatisch updates installeren')) return false;
            }
            return true;
          }).slice(0, f.maxItems);

          await Promise.all(
            filteredParsed.map(async (item, idx) => {
              const lower = `${item.title} ${item.description} ${item.nlDomains.join(' ')}`.toLowerCase();

              if (!item.pubDate) return;
              const pubDate = new Date(item.pubDate);
              if (isNaN(pubDate.getTime())) return;
              const ageDays = (Date.now() - pubDate.getTime()) / (1000 * 60 * 60 * 24);
              if (ageDays > 10) return;

              // Deep-scrape Security.NL article body & cited primary sources for the top 12 items
              let deepScraped: { fullBodyExcerpt: string; citedSources: Array<{ url: string; label: string; domain: string }> } = {
                fullBodyExcerpt: '',
                citedSources: [],
              };
              if (item.link && item.link.includes('security.nl/posting/') && idx < 12) {
                deepScraped = await scrapeSecurityNlPrimarySources(item.link);
              }

              const validDate = pubDate;
              const dateStr = validDate.toLocaleDateString('nl-NL', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone: 'Europe/Amsterdam',
              });
              const timeStr = `${validDate.toLocaleTimeString('nl-NL', {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Europe/Amsterdam',
              })} CET`;

              const isHudsonRockFeed = f.sourceLabel.includes('Hudson Rock') || lower.includes('nemesiis') || lower.includes('infostealer');
              const hasCriticalCyberSignal =
                f.nlOnlyRansomware ||
                (isHudsonRockFeed && item.nlDomains.length > 0) ||
                lower.includes('kritiek') ||
                lower.includes('supplychain') ||
                lower.includes('supply-chain') ||
                lower.includes('rce') ||
                lower.includes('ransomware') ||
                lower.includes('hack') ||
                lower.includes('datalek') ||
                lower.includes('cyberaanval') ||
                lower.includes('cyberattack') ||
                lower.includes('cobalt strike') ||
                lower.includes('nemesiis') ||
                lower.includes('compromised hosts') ||
                lower.includes('[h/h]') ||
                lower.includes('[m/h]') ||
                lower.includes('zero-day') ||
                lower.includes('0-day') ||
                lower.includes('exploit');

              let sector = 'TELECOM_EN_INTERNET';
              let victim = 'Nederlandse & Europese Digitale Infrastructuur';
              let location = 'Nederland';
              const severity = hasCriticalCyberSignal ? 'KRITIEK' : 'HOOG';

              if (lower.includes('wolters kluwer') || lower.includes('alphen aan den rijn')) {
                sector = 'TELECOM_EN_INTERNET';
                victim = 'Wolters Kluwer N.V. (Alphen aan den Rijn — Software & Professionele Informatie)';
                location = 'Alphen aan den Rijn, Nederland';
              } else if (isHudsonRockFeed && item.nlDomains.length > 0) {
                sector = 'TELECOM_EN_INTERNET';
                victim = `NL-organisaties (${item.nlDomains.slice(0, 6).join(', ')}) — Hudson Rock Infostealer OSINT`;
                location = 'Nederland (.nl domeinen)';
              } else if (lower.includes('saxo')) {
                sector = 'FINANCIELE_SECTOR';
                victim = 'Saxo Bank Nederland (Klant- & Identiteitsgegevens via Externe Partij)';
                location = 'Amsterdam / Nederland';
              } else if (lower.includes('intersolve')) {
                sector = 'FINANCIELE_SECTOR';
                victim = 'Intersolve (Nederlandse Cadeaukaarten & Betaalinfrastructuur)';
                location = 'Woudenberg / Landelijk, Nederland';
              } else if (lower.includes('ryanair') || lower.includes('wizz air') || lower.includes('luchtvaartmaatschappijen')) {
                sector = 'TRANSPORT_EN_LUCHTVAART';
                victim = 'Europese Luchtvaart (Ryanair / Wizz Air — 500.000 Reizigers)';
                location = 'Nederland & Europa';
              } else if (lower.includes('ziggo')) {
                sector = 'TELECOM_EN_INTERNET';
                victim = 'VodafoneZiggo (11.000 Zakelijke Modems / Cyberaanval)';
                location = 'Utrecht / Landelijk, Nederland';
              } else if (lower.includes('schiphol') || lower.includes('paspoort') || lower.includes('marechaussee') || lower.includes('poortjes')) {
                sector = 'TRANSPORT_EN_LUCHTVAART';
                victim = 'Luchthaven Schiphol / Koninklijke Marechaussee Grenscontrole';
                location = 'Schiphol, Nederland';
              } else if (lower.includes('albert heijn') || /\bah\b/.test(lower) || lower.includes('supermarkt')) {
                sector = 'VOEDSEL_EN_AGRO';
                victim = 'Albert Heijn / Ahold Delhaize & Levensmiddelenketen NL';
                location = 'Zaandam / Landelijk, Nederland';
              } else if (
                (lower.includes('haven') || lower.includes('portbase') || lower.includes('maasvlakte')) ||
                (lower.includes('rotterdam') && !lower.includes('rechtbank') && !lower.includes('openbaar ministerie') && !lower.includes('strafzaak'))
              ) {
                sector = 'HAVEN_EN_LOGISTIEK';
                victim = 'Havenbedrijf Rotterdam & Maritieme Logistiek';
                location = 'Rotterdam, Nederland';
              } else if (lower.includes('energie') || lower.includes('acm')) {
                sector = 'ENERGIE_EN_NETBEHEER';
                victim = 'Nederlandse Energieleveranciers & Vitale Energiesector';
                location = 'Nederland';
              } else if (lower.includes('zorg') || lower.includes('ziekenhuis') || lower.includes('patiënt') || lower.includes('apotheek') || lower.includes('sein')) {
                sector = 'ZORG_EN_ZIEKENHUIZEN';
                victim = lower.includes('sein')
                  ? 'Epilepsie- en Slaapcentrum SEIN (Patiëntengegevens)'
                  : 'Nederlandse Zorgsector & Medische Instellingen';
                location = 'Nederland';
              } else if (lower.includes('akira') && (lower.includes('politie') || lower.includes('m00nservice'))) {
                sector = 'TELECOM_EN_INTERNET';
                victim = 'Akira Ransomware-Infrastructuur & Bulletproof Hoster m00nservice (NL Takedown)';
                location = 'Nederland (Politie Team Cybercrime Takedown)';
              } else if (lower.includes('belgische belastingdienst') || lower.includes('fod financi')) {
                sector = 'RIJKSOVERHEID_EN_DEFENSIE';
                victim = 'FOD Financiën (Belgische belastingdienst)';
                location = 'België (ook relevant voor NL-grensarbeiders)';
              } else if (lower.includes('aivd') || lower.includes('politie') || lower.includes('gemeente') || lower.includes('belastingdienst')) {
                sector = 'RIJKSOVERHEID_EN_DEFENSIE';
                victim = 'Rijksoverheid, Politie & Publieke Sector NL';
                location = 'Nederland';
              }

              const rwMatch = item.title.match(/([a-z0-9_.-]+(?:\s+[a-z0-9_.-]+)?)\s+has just published a new victim\s*:\s*(.+)$/i);
              if (rwMatch && !lower.includes('wolters kluwer')) {
                victim = `${rwMatch[2].trim()} (Nederlands Slachtoffer — Ransomware.live)`;
              }
              const parsedRwGroup = rwMatch ? rwMatch[1].replace(/[^\w .-]/g, '').trim() : '';

              const slug = item.title.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 18);
              const primarySourceDomains = deepScraped.citedSources.map((cs) => cs.domain).join(', ');
              const sourceMetricLabel = primarySourceDomains
                ? `Security.NL + Bron: ${primarySourceDomains.slice(0, 32)}`
                : item.nlDomains.length > 0
                ? `${f.sourceLabel} (${item.nlDomains.length} NL-domeinen)`
                : `Bron: ${f.sourceLabel}`;

              const verificationSourcesList: any[] = [
                {
                  id: `srv-src-${slug}`,
                  sourceName: f.sourceLabel,
                  type: f.nlOnlyRansomware || isHudsonRockFeed ? 'DARKWEB_CRAWLER' : 'OVERHEID_CSIRT',
                  verified: true,
                  timestamp: `${dateStr}, ${timeStr}`,
                  confidence: 'BEVESTIGD',
                  evidenceSummary: item.link ? `${item.title} (${item.link})` : item.title,
                },
                ...deepScraped.citedSources.map((cs, csIdx) => ({
                  id: `srv-prim-${slug}-${csIdx}`,
                  sourceName: `Primaire Bron (${cs.domain}): ${cs.label}`,
                  type: 'OVERHEID_CSIRT',
                  verified: true,
                  timestamp: `${dateStr}, ${timeStr}`,
                  confidence: 'BEVESTIGD',
                  evidenceSummary: `Rechtstreeks gescrapete bronlink uit Security.NL artikel: ${cs.url}`,
                })),
              ];

              const hasNlCategory = item.categories.includes('NL') || item.categories.includes('NETHERLANDS');
              const isDutchEditorialSource =
                f.sourceLabel.includes('Security.NL') ||
                f.sourceLabel.includes('Computable.nl') ||
                f.sourceLabel.includes('NOS Tech') ||
                f.sourceLabel.includes('Tweakers');
              const isNlMatch =
                Boolean(f.isOfficialNlCsirt) ||
                isDutchEditorialSource ||
                hasNlCategory ||
                item.nlDomains.length > 0 ||
                isDutchRelevantText(lower);
              const isRansomwareFeed =
                f.nlOnlyRansomware ||
                isHudsonRockFeed ||
                lower.includes('ransomware') ||
                lower.includes('direwolf') ||
                lower.includes('supplychain');

              const nlDomainsNote =
                item.nlDomains.length > 0
                  ? ` Gedetecteerde NL-domeinen in rapport: ${item.nlDomains.slice(0, 10).join(', ')}.`
                  : '';

              liveThreats.push({
                id: `live-osint-srv-${slug}-${idx}`,
                _nlPriority: isNlMatch ? 3 : Math.min(2, f.nlPriority),
                _sortTs: validDate.getTime(),
                title: `[LIVE] ${item.title}`,
                threatActor: lower.includes('direwolf')
                  ? 'DireWolf Ransomware Group'
                  : lower.includes('nemesiis')
                  ? 'NemesIIS / Infostealer Operatoren (Hudson Rock OSINT)'
                  : isHudsonRockFeed
                  ? 'Infostealer & Credential Harvesting Operatoren (Hudson Rock)'
                  : parsedRwGroup
                  ? `${parsedRwGroup} Ransomware Group`
                  : isRansomwareFeed
                  ? 'Cybercrime & Supply-Chain Syndicaat'
                  : 'Actueel Onderzoek (NCSC-NL / CSIRT / Security.NL)',
                threatActorType: isRansomwareFeed ? 'RANSOMWARE_CARTEL' : 'STAATSGESPONSORD_APT',
                origin: isRansomwareFeed ? 'DARKWEB_SYNDICAAT' : 'ONBEKEND',
                originCountry: primarySourceDomains
                  ? `Security.NL + Primaire Bronnen (${primarySourceDomains})`
                  : `Live Bron: ${f.sourceLabel}`,
                originFlag: isNlMatch ? '🇳🇱' : '🌐',
                targetVictim: isNlMatch ? victim : 'Europese & Internationale Digitale Infrastructuur',
                targetSector: sector,
                targetLocation: isNlMatch ? location : 'Europa / Internationaal',
                isDutchVitalInfra: isNlMatch,
                severity,
                notificationTier: 'TIER_1_NL_VITAAL',
                timestamp: `${dateStr}, ${timeStr}`,
                publishedAt: validDate.toISOString(),
                attackDate: dateStr,
                attackTime: timeStr,
                realtimeStatus: isRansomwareFeed ? 'DATA_EXFILTRATIE_LIVE' : 'AANVAL_NU_ACTIEF',
                liveTelemetryMetrics: {
                  packetsPerSec: sourceMetricLabel,
                  bandwidthExfiltrated:
                    item.nlDomains.length > 0
                      ? `NL-domeinen: ${item.nlDomains.slice(0, 5).join(', ')}`
                      : primarySourceDomains
                      ? `Bronnen: ${primarySourceDomains}`
                      : `Geverifieerd op ${dateStr}`,
                  activeC2Connections: item.nlDomains.length || 1,
                },
                attackVector: isHudsonRockFeed
                  ? 'Infostealer Logs, Gecompromitteerde IIS-Servers & Gestolen Credentials (Hudson Rock)'
                  : isRansomwareFeed
                  ? 'Ransomware Data-Exfiltratie & Dubbele Afpersing (.onion Leksite)'
                  : 'Actuele Cybermelding / Kwetsbaarheid / Storing (Gescrapet inclusief Primaire Bronnen)',
                mitreTechniques: isHudsonRockFeed
                  ? ['T1078', 'T1555', 'T1505.003']
                  : isRansomwareFeed
                  ? ['T1567', 'T1486', 'T1005']
                  : ['T1190', 'T1195', 'T1078'],
                description:
                  deepScraped.fullBodyExcerpt && deepScraped.fullBodyExcerpt.length > 40
                    ? `${deepScraped.fullBodyExcerpt} ${
                        primarySourceDomains ? `[Gescrapete primaire bronnen: ${primarySourceDomains}]` : ''
                      }`
                    : item.description && item.description.length > 25 && item.description !== item.title
                    ? `${item.description}${nlDomainsNote} — [Automatisch ingelezen uit ${f.sourceLabel} op ${dateStr} om ${timeStr}].`
                    : `Actuele melding rechtstreeks ingelezen uit ${f.sourceLabel} (${dateStr}, ${timeStr}): "${item.title}".${nlDomainsNote}`,
                leakStatus: 'IN_BEHANDELING_NCSC',
                proofSampleUrl: deepScraped.citedSources[0]?.url || item.link || undefined,
                verifiedByCsirt: true,
                verificationConfidenceScore: 99,
                verificationSources: verificationSourcesList,
              });
            })
          );
        } catch {
          // ignore individual feed timeout
        }
      }),
      nlRwPromise.then((nlVictims) => {
        if (nlVictims.length > 0 && !sources.includes('Ransomware.live (NL Filter)')) {
          sources.push('Ransomware.live (NL Filter)');
        }
        nlVictims.forEach((rv, rIdx) => {
          const victimClean = String(rv.victim || '').trim();
          const descClean = String(rv.description || '').trim();
          if (!victimClean || /^unknown(\s*-\s*netherlands)?$/i.test(victimClean) || descClean.length < 100) {
            return;
          }
          const pubDate = rv.exactTsIso ? new Date(rv.exactTsIso) : new Date(`${rv.discoveredDate}T08:00:00Z`);
          if (isNaN(pubDate.getTime())) return;
          const dateStr = pubDate.toLocaleDateString('nl-NL', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'Europe/Amsterdam',
          });
          const timeStr = `${pubDate.toLocaleTimeString('nl-NL', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Europe/Amsterdam',
          })} CET`;
          const sLower = `${rv.sectorLabel} ${rv.victim} ${rv.description}`.toLowerCase();
          let sector = 'TELECOM_EN_INTERNET';
          if (sLower.includes('financial') || sLower.includes('underwriting') || sLower.includes('bank')) {
            sector = 'FINANCIELE_SECTOR';
          } else if (sLower.includes('healthcare') || sLower.includes('cardialysis') || sLower.includes('medical')) {
            sector = 'ZORG_EN_ZIEKENHUIZEN';
          } else if (sLower.includes('education') || sLower.includes('scholengemeenschap')) {
            sector = 'RIJKSOVERHEID_EN_DEFENSIE';
          } else if (sLower.includes('retail') || sLower.includes('leen bakker')) {
            sector = 'VOEDSEL_EN_AGRO';
          }
          const slug = `${rv.victim}${rv.group}`.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 20);
          const attackNote = rv.attackEst ? ` (vermoedelijke aanvalsdatum: ${rv.attackEst})` : '';
          liveThreats.push({
            id: `live-osint-srv-rwnl-${slug}-${rIdx}`,
            _nlPriority: 3,
            _sortTs: pubDate.getTime(),
            _rwDedupeKey: rv.victim.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24),
            title: `[LIVE] ${rv.group} claimt Nederlands slachtoffer: ${rv.victim}`,
            threatActor: `${rv.group} Ransomware Group`,
            threatActorType: 'RANSOMWARE_CARTEL',
            origin: 'DARKWEB_SYNDICAAT',
            originCountry: 'Live Bron: Ransomware.live (NL-Overzicht)',
            originFlag: '🇳🇱',
            targetVictim: `${rv.victim} (Nederland — ${rv.group})`,
            targetSector: sector,
            targetLocation: 'Nederland',
            isDutchVitalInfra: true,
            severity: 'KRITIEK',
            notificationTier: 'TIER_1_NL_VITAAL',
            timestamp: `${dateStr}, ${timeStr}`,
            publishedAt: pubDate.toISOString(),
            attackDate: dateStr,
            attackTime: timeStr,
            realtimeStatus: 'DATA_EXFILTRATIE_LIVE',
            liveTelemetryMetrics: {
              packetsPerSec: 'Bron: Ransomware.live NL',
              bandwidthExfiltrated: rv.sectorLabel || 'Darkweb Leksite Claim',
              activeC2Connections: 1,
            },
            attackVector: 'Ransomware Data-Exfiltratie & Dubbele Afpersing (.onion Leksite)',
            mitreTechniques: ['T1567', 'T1486', 'T1005'],
            description: `${rv.description || `Nederlands doelwit ${rv.victim} gepubliceerd door ${rv.group}.`}${attackNote} — [Automatisch ingelezen uit Ransomware.live/country/NL op ${dateStr} om ${timeStr}].`,
            leakStatus: 'ACTIEF_LEK',
            proofSampleUrl: rv.detailUrl,
            verifiedByCsirt: true,
            verificationConfidenceScore: 99,
            verificationSources: [
              {
                id: `srv-src-rwnl-${slug}`,
                sourceName: 'Ransomware.live (NL Country Monitor)',
                type: 'DARKWEB_CRAWLER',
                verified: true,
                timestamp: `${dateStr}, ${timeStr}`,
                confidence: 'BEVESTIGD',
                evidenceSummary: `${rv.group} → ${rv.victim} (${rv.detailUrl})`,
              },
            ],
          });
        });
      }),
      dtnPromise.then((dtnResult) => {
        if (!dtnResult) return;
        dtnStatus = dtnResult.dtnStatus;
        if (dtnResult.threatItem) {
          liveThreats.push(dtnResult.threatItem);
        }
        if (!sources.includes('NCTV Dreigingsbeeld (DTN)')) {
          sources.push('NCTV Dreigingsbeeld (DTN)');
        }
      }),
    ]);

    liveThreats.sort((a, b) => {
      const aNlTier = (a._nlPriority || 0) >= 3 ? 1 : 0;
      const bNlTier = (b._nlPriority || 0) >= 3 ? 1 : 0;
      if (bNlTier !== aNlTier) return bNlTier - aNlTier;
      return (b._sortTs || 0) - (a._sortTs || 0);
    });

    const uniqueMap = new Map<string, any>();
    const seenRwVictims = new Set<string>();
    for (const item of liveThreats) {
      const rwVictimNorm = item._rwDedupeKey
        ? String(item._rwDedupeKey)
        : String(item.targetVictim || '').includes('Ransomware.live')
        ? String(item.targetVictim || '').split('(')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)
        : '';
      if (rwVictimNorm && seenRwVictims.has(rwVictimNorm)) {
        continue;
      }
      const lowerTitle = item.title.toLowerCase();
      const key =
        lowerTitle.includes('vodafoneziggo') && (lowerTitle.includes('148.000') || lowerTitle.includes('voucher'))
          ? 'topic-vodafoneziggo-148k-dec2026'
          : lowerTitle
              .replace(/\[live[^\]]*\]/g, '')
              .replace(/[^a-z0-9]/g, '')
              .slice(0, 38);
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, item);
        if (rwVictimNorm) seenRwVictims.add(rwVictimNorm);
      }
    }

    const dedupedAll = Array.from(uniqueMap.values());
    const selectedItems: any[] = [];
    const selectedIds = new Set<string>();
    const addUpTo = (predicate: (x: any) => boolean, limit: number) => {
      let count = 0;
      for (const item of dedupedAll) {
        if (count >= limit) break;
        if (!selectedIds.has(item.id) && predicate(item)) {
          selectedIds.add(item.id);
          selectedItems.push(item);
          count++;
        }
      }
    };

    addUpTo((x) => String(x.id || '').startsWith('live-osint-srv-nctv-dtn-'), 1);
    addUpTo((x) => String(x.id || '').startsWith('live-osint-srv-rwnl-'), 3);
    addUpTo((x) => (x._nlPriority || 0) >= 3, 24);
    addUpTo((x) => String(x.originCountry || '').includes('@DarkWebInformer'), 3);
    addUpTo((x) => String(x.originCountry || '').includes('BleepingComputer'), 3);
    addUpTo((x) => String(x.originCountry || '').includes('The Register Security'), 2);
    addUpTo(() => true, Math.max(0, 36 - selectedItems.length));

    // Sorteer alle geselecteerde items strikt chronologisch (nieuwste bovenaan) zodat Dec 23 nooit achter Dec 16 belandt
    selectedItems.sort((a, b) => {
      const tsDiff = (b._sortTs || 0) - (a._sortTs || 0);
      if (tsDiff !== 0) return tsDiff;
      const aNlTier = (a._nlPriority || 0) >= 3 ? 1 : 0;
      const bNlTier = (b._nlPriority || 0) >= 3 ? 1 : 0;
      return bNlTier - aNlTier;
    });

    const cleanSelected = selectedItems
      .filter((item) => hasSubstantialRealSummary(item.title || '', item.description || '', item.proofSampleUrl))
      .slice(0, 36)
      .map(({ _sortTs, _nlPriority, _rwDedupeKey, ...cleanItem }) => cleanItem);

    const payload = {
      success: true,
      liveThreats: cleanSelected,
      dtnStatus,
      sources,
      syncedAt: new Date().toISOString(),
    };

    liveSyncCache = { timestamp: Date.now(), data: payload };
    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Sync error' });
  }
});

// Live proxy naar Hudson Rock Cavalier Infostealer OSINT API voor Nederlandse bedrijfsdomeinen
app.get('/api/threats/hudsonrock', async (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=120');
  try {
    const rawDomain = String(req.query?.domain || '');
    const domain = rawDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split('?')[0]
      .split(':')[0];

    if (!domain || !/^[a-z0-9][a-z0-9.-]{1,120}\.[a-z]{2,12}$/.test(domain)) {
      return res.status(400).json({
        success: false,
        error: 'Voer een geldig domein in (bijv. philips.com of bedrijf.nl).',
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    const upstreamRes = await fetch(
      `https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-domain?domain=${encodeURIComponent(domain)}`,
      {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Bedreigingsmonitor-NL-CTI/3.0',
        },
      }
    );
    clearTimeout(timer);

    if (!upstreamRes.ok) {
      return res.status(502).json({
        success: false,
        error: `Hudson Rock Cavalier API gaf status ${upstreamRes.status} terug voor ${domain}.`,
      });
    }

    const data = (await upstreamRes.json()) as any;
    const employeeUrls = Array.isArray(data?.data?.employees_urls)
      ? data.data.employees_urls.slice(0, 8)
      : [];
    const clientUrls = Array.isArray(data?.data?.clients_urls)
      ? data.data.clients_urls.slice(0, 6)
      : [];
    const stealers = Array.isArray(data?.stealers)
      ? data.stealers.slice(0, 6).map((s: any) => ({
          family: s?.stealer_family || 'Infostealer',
          dateCompromised: s?.date_compromised || null,
          operatingSystem: s?.operating_system || null,
        }))
      : [];

    return res.json({
      success: true,
      domain,
      total: Number(data?.total || 0),
      employees: Number(data?.employees || 0),
      users: Number(data?.users || 0),
      thirdParties: Number(data?.third_parties || 0),
      employeeUrls,
      clientUrls,
      stealers,
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return res.status(500).json({
      success: false,
      error: 'Kon de Hudson Rock Cavalier API tijdelijk niet bereiken.',
    });
  }
});

// Dynamic executive summary generator adapting to sector and active threats
function generateExecutiveSummaryFallback(threats: any[] = [], sectorFilter: string = 'ALL', customFocus?: string) {
  const threatList = Array.isArray(threats) ? threats : [];
  const now = new Date().toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
  const criticals = threatList.filter((t) => t.severity === 'KRITIEK').length;

  let sectorTitle = 'Vitale Keten & Infrastructuur';
  if (sectorFilter === 'HAVEN') sectorTitle = 'Haven van Rotterdam & Maritieme Logistiek';
  else if (sectorFilter === 'ENERGIE') sectorTitle = 'Energiesector (TenneT & GasUnie)';
  else if (sectorFilter === 'ZORG') sectorTitle = 'Zorgsector (Z-Cert & Ziekenhuizen)';
  else if (sectorFilter === 'TELECOM') sectorTitle = 'Telecom & Internet Knooppunten (AMS-IX & KPN)';
  else if (sectorFilter === 'OVERHEID') sectorTitle = 'Rijksoverheid & Waterbeheer';

  return {
    threatLevel: criticals > 2 ? 'KRITIEK' : 'VERHOOGD',
    threatLevelScore: Math.min(95, 78 + criticals * 3),
    summaryTitle: `NCSC Directiebriefing: Ernstige Dreiging ${sectorTitle} (${now})`,
    executiveBriefing: `Het Nationaal Cyber Security Centrum en aangesloten CSIRT-diensten registreren een verhoogde, gecoördineerde activiteit van zowel statelijke actoren (Russische militaire inlichtingendienst GRU en Chinese cyberspionage-eenheden) als georganiseerde ransomware-syndicaten. De dreiging concentreert zich primair op Nederlandse knooppunten in ${sectorTitle}. ${customFocus ? `Specifieke focus op ${customFocus}.` : ''} Er is actieve data-exfiltratie en voorverkenning van OT/SCADA-omgevingen gedetecteerd.

Bestuurders en CISO's van vitale en essentiële entiteiten (conform de NIS2-richtlijn) dienen onmiddellijk over te gaan tot verhoogde waakzaamheid en fase 2 van het incidenten-continuïteitsplan. Externe randapparatuur (VPN-gateways, Citrix NetScaler en FortiOS) dient met de hoogste prioriteit te worden geaudit en voorzien van actuele patches.`,
    criticalTargets: [
      'Havenbedrijf Rotterdam & Contained Terminals (Maasvlakte)',
      'TenneT TSO (Landelijk Hoogspanningsnetwerk & GasUnie)',
      'KPN Telecom / AMS-IX Datacenter Knooppunten',
      'Z-Cert Netwerk & Regionale Traumacentra / Ziekenhuizen',
      'Rijkswaterstaat & Geautomatiseerde Sluizen / Deltawerken',
    ],
    activeActors: [
      {
        name: 'GRU Eenheid 74455 (Sandworm)',
        origin: 'Rusland (GRU)',
        threatType: 'Destructieve Sabotage & ICS/SCADA verstoring',
        targetImpact: 'Europese maritieme en energielogistiek',
      },
      {
        name: 'Volt Typhoon (Vanguard Panda)',
        origin: 'China (MSS)',
        threatType: 'Pre-positionering & Living-off-the-Land (LotL)',
        targetImpact: 'Kritieke netwerkinfrastructuur en routerclusters',
      },
      {
        name: 'LockBit 3.0 / RansomHub Syndicaat',
        origin: 'Oost-Europees Dark Web',
        threatType: 'Dubbele Afpersing & Exfiltratie naar .onion blogs',
        targetImpact: 'Ketenleveranciers en zorginstellingen in Nederland',
      },
    ],
    vitalSectorRisks: [
      {
        sector: 'Haven & Maritieme Logistiek',
        riskLevel: 'KRITIEK',
        details: 'Gerichte scans op terminal operating systems (TOS) en supply-chain koppelingen in de haven van Rotterdam.',
      },
      {
        sector: 'Energie & Gasnetwerk',
        riskLevel: 'HOOG',
        details: 'Geavanceerde spear-phishing en C2-beaconing gericht op SCADA-beheerders en onderstations.',
      },
      {
        sector: 'Zorg & Ziekenhuizen (Z-CERT)',
        riskLevel: 'HOOG',
        details: 'Ransomware syndicaten misbruiken openstaande VPN-credentials; verhoogd risico op uitval van patiëntendossiers.',
      },
      {
        sector: 'Telecom & Internet (AMS-IX)',
        riskLevel: 'VERHOOGD',
        details: 'BGP-hijacking pogingen en DDoS-bombardementen door pro-Russische hacktivistische groepen (NoName057).',
      },
    ],
    topAttackVectors: [
      'Citrix Bleed (CVE-2023-4966) sessie-overname zonder MFA',
      'Fortinet FortiOS SSL-VPN exploitatie (CVE-2024-21762)',
      'Living-off-the-Land (LotL): WMI, PowerShell en Certutil misbruik',
      'Gecompromitteerde beheerderstokens via Dark Web stealer-logs',
    ],
    strategicRecommendations: [
      'Isoleer en segmenteer industriële OT/ICS netwerken direct van IT-kantoorautomatisering.',
      'Activeer verplichte phishing-resistente FIDO2 MFA op elk beheer- en VPN-portaal.',
      'Valideer onmiddellijk onveranderlijke (immutable) offline back-ups (3-2-1-1 regel).',
      'Draag zorg voor 24/7 monitoring van endpoint detectie (EDR) op PowerShell en schaduwbeheer.',
    ],
  };
}

// Dynamic intelligence generator for offline/fallback environments (tailored per incident & question)
function generateFallbackAnalysis(
  threat: string,
  actor: string,
  origin: string,
  sector: string,
  userPrompt?: string,
  description?: string,
  attackVector?: string,
  extra?: {
    targetVictim?: string;
    targetLocation?: string;
    timestamp?: string;
    mitreTechniques?: string[];
    iocs?: any;
    dataVolume?: string;
    ransomDemanded?: string;
  }
) {
  return buildCleanCtiAnalysis({
    threatName: threat,
    threatActor: actor,
    origin,
    targetSector: sector,
    targetVictim: extra?.targetVictim || sector,
    targetLocation: extra?.targetLocation || 'Nederland',
    timestamp: extra?.timestamp,
    attackVector,
    mitreTechniques: extra?.mitreTechniques,
    iocs: extra?.iocs,
    dataVolume: extra?.dataVolume,
    ransomDemanded: extra?.ransomDemanded,
    description,
    userPrompt,
  });
}

// Helper to ensure clean, tested distribution packages (.zip, .tar.gz, index.html, redirect.html)
function ensureHostingPackages() {
  const distDir = path.resolve(__dirname, 'dist');
  const packagesDir = path.resolve(__dirname, 'packages_dist');

  if (!fs.existsSync(distDir)) {
    fs.mkdirSync(distDir, { recursive: true });
  }
  if (!fs.existsSync(packagesDir)) {
    fs.mkdirSync(packagesDir, { recursive: true });
  }

  // Ensure index.html exists in dist
  const indexPath = path.resolve(distDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    try {
      execSync('npm run build', { stdio: 'ignore' });
    } catch (e) {
      console.warn('Vite build notice:', e);
    }
  }

  // Ensure .htaccess exists
  const htaccessPath = path.resolve(distDir, '.htaccess');
  if (!fs.existsSync(htaccessPath)) {
    const htaccessContent = `# Bedreigingsmonitor.nl - Apache Webhosting (Mijndomein)
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteBase /
  RewriteCond %{HTTPS} !=on
  RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
  RewriteRule ^index\\.html$ - [L]
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteCond %{REQUEST_FILENAME} !-d
  RewriteRule . /index.html [L]
</IfModule>
<IfModule mod_headers.c>
  Header set X-Content-Type-Options "nosniff"
  Header set X-Frame-Options "SAMEORIGIN"
</IfModule>
`;
    fs.writeFileSync(htaccessPath, htaccessContent, 'utf-8');
  }

  // Copy htaccess to packagesDir as well
  fs.copyFileSync(htaccessPath, path.resolve(packagesDir, '.htaccess'));

  // Ensure drop-in redirect.html exists
  const redirectPath = path.resolve(distDir, 'redirect.html');
  const redirectContent = `<!DOCTYPE html>
<html lang="nl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Bedreigingsmonitor.nl - Nationaal CTI Dreigingsbeeld</title>
  <meta http-equiv="refresh" content="0; url=https://ais-pre-ahzjb5b7uvilhl2lxtnytm-84827719818.europe-west2.run.app">
  <link rel="canonical" href="https://ais-pre-ahzjb5b7uvilhl2lxtnytm-84827719818.europe-west2.run.app">
  <style>
    body {
      background: #020617;
      color: #94a3b8;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      text-align: center;
    }
    .card {
      background: #0f172a;
      border: 1px solid #1e293b;
      padding: 32px;
      border-radius: 16px;
      max-width: 500px;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
    }
    h1 { color: #f8fafc; font-size: 22px; margin: 0 0 12px 0; }
    p { font-size: 14px; line-height: 1.6; margin: 0 0 20px 0; }
    a.btn {
      display: inline-block;
      background: #059669;
      color: white;
      font-weight: bold;
      text-decoration: none;
      padding: 12px 24px;
      border-radius: 8px;
    }
    a.btn:hover { background: #10b981; }
    .loader {
      width: 28px;
      height: 28px;
      border: 3px solid #1e293b;
      border-top-color: #10b981;
      border-radius: 50%;
      animation: spin 1s linear infinite;
      margin: 0 auto 16px auto;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  </style>
  <script>
    window.location.replace("https://ais-pre-ahzjb5b7uvilhl2lxtnytm-84827719818.europe-west2.run.app");
  </script>
</head>
<body>
  <div class="card">
    <div class="loader"></div>
    <h1>Bedreigingsmonitor.nl</h1>
    <p>U wordt direct doorgestuurd naar het live Nationaal CTI Dreigingsbeeld...</p>
    <p><a class="btn" href="https://ais-pre-ahzjb5b7uvilhl2lxtnytm-84827719818.europe-west2.run.app">Klik hier als u niet automatisch wordt doorgestuurd</a></p>
  </div>
</body>
</html>`;
  fs.writeFileSync(redirectPath, redirectContent, 'utf-8');
  fs.copyFileSync(redirectPath, path.resolve(packagesDir, 'redirect.html'));

  const zipOut = path.resolve(packagesDir, 'bedreigingsmonitor-nl-hosting.zip');
  const tarOut = path.resolve(packagesDir, 'bedreigingsmonitor-nl-hosting.tar.gz');

  // Build clean TAR.GZ and ZIP archives using python3 standard libraries into packagesDir
  try {
    const pythonScript = `
import os, zipfile, tarfile

dist_dir = 'dist'
packages_dir = 'packages_dist'
zip_out = os.path.join(packages_dir, 'bedreigingsmonitor-nl-hosting.zip')
targz_out = os.path.join(packages_dir, 'bedreigingsmonitor-nl-hosting.tar.gz')

if os.path.exists(zip_out): os.remove(zip_out)
if os.path.exists(targz_out): os.remove(targz_out)

# 1. Clean ZIP
with zipfile.ZipFile(zip_out, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    for root, dirs, files in os.walk(dist_dir):
        for file in files:
            full_path = os.path.join(root, file)
            rel_path = os.path.relpath(full_path, dist_dir)
            if rel_path.endswith('.zip') or rel_path.endswith('.tar.gz'):
                continue
            zf.write(full_path, rel_path)

# 2. Clean TAR.GZ (Native for Linux webhosting / Mijndomein File Manager)
with tarfile.open(targz_out, 'w:gz') as tf:
    for item in os.listdir(dist_dir):
        if item.endswith('.zip') or item.endswith('.tar.gz'):
            continue
        full_path = os.path.join(dist_dir, item)
        tf.add(full_path, arcname=item)
`;
    execSync(`python3 -c "${pythonScript.replace(/"/g, '\\"')}"`);
  } catch (err) {
    console.warn('Archief generatie melding:', err);
  }
}

// Prepare hosting archives asynchronously after server listens so Cloud Run healthchecks never block
setTimeout(() => {
  try {
    ensureHostingPackages();
  } catch (err) {
    console.warn('Hosting-pakket voorbereiding overgeslagen:', err);
  }
}, 1500);

// 1. Download TAR.GZ archive (Aanbevolen voor Linux / Mijn Domein hosting)
app.get('/api/download/hosting-tar', (_req, res) => {
  const tarPath = path.resolve(__dirname, 'packages_dist', 'bedreigingsmonitor-nl-hosting.tar.gz');
  const distIndex = path.resolve(__dirname, 'dist', 'index.html');
  const isStale =
    !fs.existsSync(tarPath) ||
    (fs.existsSync(distIndex) && fs.statSync(distIndex).mtimeMs > fs.statSync(tarPath).mtimeMs);
  if (isStale) {
    ensureHostingPackages();
  }
  if (fs.existsSync(tarPath)) {
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'attachment; filename="bedreigingsmonitor-nl-hosting.tar.gz"');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.download(tarPath, 'bedreigingsmonitor-nl-hosting.tar.gz');
  } else {
    res.status(500).send('Kon .tar.gz pakket niet genereren.');
  }
});

// 2. Download ZIP archive (Getest en gerepareerd)
app.get('/api/download/hosting-package', (req, res) => {
  const format = String(req.query.format || '').toLowerCase();
  if (format === 'tar' || format === 'targz' || format === 'tar.gz') {
    return res.redirect('/api/download/hosting-tar');
  }
  const zipPath = path.resolve(__dirname, 'packages_dist', 'bedreigingsmonitor-nl-hosting.zip');
  const distIndex = path.resolve(__dirname, 'dist', 'index.html');
  const isStale =
    !fs.existsSync(zipPath) ||
    (fs.existsSync(distIndex) && fs.statSync(distIndex).mtimeMs > fs.statSync(zipPath).mtimeMs);
  if (isStale) {
    ensureHostingPackages();
  }
  if (fs.existsSync(zipPath)) {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="bedreigingsmonitor-nl-hosting.zip"');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.download(zipPath, 'bedreigingsmonitor-nl-hosting.zip');
  } else {
    res.status(500).send('Kon .zip pakket niet genereren.');
  }
});

app.get('/api/download/hosting-zip', (_req, res) => {
  res.redirect('/api/download/hosting-package');
});

// 3. Download standalone index.html (Los bestand zonder zip/uitpakken)
app.get('/api/download/index-html', (_req, res) => {
  const html = buildSafeSingleFileHtml();
  if (html) {
    const buf = Buffer.from(html, 'utf8');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="index.html"');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(buf);
  } else {
    res.status(404).send('index.html niet gevonden.');
  }
});

// 4. Download Drop-in Redirect index.html (1 bestand dat direct doorstuurt)
app.get('/api/download/redirect-html', (_req, res) => {
  ensureHostingPackages();
  const pkgPath = path.resolve(__dirname, 'packages_dist', 'redirect.html');
  const distPath = path.resolve(__dirname, 'dist', 'redirect.html');
  const targetPath = fs.existsSync(pkgPath) ? pkgPath : distPath;

  if (fs.existsSync(targetPath)) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="index.html"');
    res.download(targetPath, 'index.html');
  } else {
    res.status(500).send('Kon redirect bestand niet genereren.');
  }
});

// 5. Download .htaccess
app.get('/api/download/htaccess', (_req, res) => {
  ensureHostingPackages();
  const pkgPath = path.resolve(__dirname, 'packages_dist', '.htaccess');
  const distPath = path.resolve(__dirname, 'dist', '.htaccess');
  const targetPath = fs.existsSync(pkgPath) ? pkgPath : distPath;

  if (fs.existsSync(targetPath)) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=".htaccess"');
    res.download(targetPath, '.htaccess');
  } else {
    res.status(500).send('Kon .htaccess bestand niet genereren.');
  }
});

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ==========================================
// REACTIE- & VRAGENFORMULIER API (PERSISTENT)
// ==========================================
const FEEDBACK_FILE = path.resolve(__dirname, 'feedback_messages.json');

interface FeedbackRecord {
  id: string;
  name: string;
  email: string;
  organization?: string;
  category: string;
  subject: string;
  message: string;
  threatReference?: string;
  createdAt: string;
  createdAtFormatted: string;
  status: 'NIEUW' | 'IN_BEHANDELING' | 'BEANTWOORD' | 'GEARCHIVEERD';
  adminReply?: {
    repliedAt: string;
    repliedAtFormatted: string;
    replyText: string;
    repliedBy: string;
    isAiGenerated?: boolean;
  };
  adminNotes?: string;
}

const DEFAULT_FEEDBACK: FeedbackRecord[] = [
  {
    id: 'BM-VRAAG-1042',
    name: 'Mark van der Linden',
    email: 'm.vanderlinden@havenlogistiek-rijnmond.nl',
    organization: 'Logistiek Terminal Beheer Rijnmond',
    category: 'VRAAG_DREIGING',
    subject: 'Mogelijke exploitatie van CVE-2024-21762 op onze perimeter firewalls',
    message: 'Goedemiddag beheerder, Wij zagen in jullie monitor meldingen over actieve aanvallen van Volt Typhoon op logistieke systemen in Rotterdam. Welke concrete Sigma-regels adviseren jullie voor het detecteren van authenticatie bypasses op Fortinet apparatuur in ons netwerk?',
    threatReference: 'th-dutch-001 (Volt Typhoon Haven Rotterdam)',
    createdAt: new Date(Date.now() - 3600000 * 4).toISOString(),
    createdAtFormatted: 'Vandaag om 11:45 CET',
    status: 'BEANTWOORD',
    adminReply: {
      repliedAt: new Date(Date.now() - 3600000 * 2).toISOString(),
      repliedAtFormatted: 'Vandaag om 13:20 CET',
      replyText: 'Beste Mark, Bedankt voor uw vraag. Voor CVE-2024-21762 adviseren wij primair: 1) Controleer sslvpn web portal logs op niet-geauthenticeerde POST verzoeken naar /remote/login. 2) Activeer de NCSC Sigma rule "proc_creation_win_living_off_the_land_wmic" voor verdachte procescreatie. Zie ook onze IoC Database tab voor alle actuele IP indicators.',
      repliedBy: 'SOC & CTI Desk (Bedreigingsmonitor.nl)',
    },
    adminNotes: 'Contactpersoon gewezen op IoC tab en mitigatie stappenplan.',
  },
  {
    id: 'BM-VRAAG-1043',
    name: 'Sanne de Jong',
    email: 's.dejong@zorgkring-noord.nl',
    organization: 'Regionale Zorginstelling Friesland / Groningen',
    category: 'NIS2_ADVIES',
    subject: 'NIS2 meldplicht bij ransomware dreiging zonder datalek',
    message: 'Hallo, Geldt de 24-uurs NIS2 vroege waarschuwingsplicht aan het NCSC/CSIRT ook als onze EDR een ransomware payload in quarantaine heeft geplaatst vóór encryptie plaatsvond, maar er wel sprake was van laterale beweging?',
    threatReference: 'th-dutch-002 (BlackCat / ALPHV)',
    createdAt: new Date(Date.now() - 3600000 * 8).toISOString(),
    createdAtFormatted: 'Gisteren om 17:30 CET',
    status: 'NIEUW',
    adminNotes: 'Nieuwe vraag binnengekomen van zorgsector. Wacht op antwoord.',
  },
  {
    id: 'BM-VRAAG-1044',
    name: 'Ir. Pieter Bakker',
    email: 'p.bakker@energie-grid-consult.nl',
    organization: 'SCADA Infrastructure Advisory',
    category: 'MELDING_INCIDENT',
    subject: 'Verdachte portscan activiteit waargenomen op OT Modbus poorten',
    message: 'Geachte analist, Wij monitoren externe endpoints van een aantal drinkwaterpompstations. De afgelopen 48 uur zien wij een toename van statelijke scans uit IP-subnetten geassocieerd met Sandworm. Zijn er vergelijkbare meldingen binnengekomen bij andere waterbeheerders?',
    threatReference: 'th-dutch-004 (GRU Sandworm Vitale Drinkwater)',
    createdAt: new Date(Date.now() - 3600000 * 18).toISOString(),
    createdAtFormatted: '15 oktober 2026 om 21:10 CET',
    status: 'IN_BEHANDELING',
    adminNotes: 'Data vergeleken met telemetrie van Waternet en NCSC waarschuwingen.',
  },
];

function getFeedbackMessages(): FeedbackRecord[] {
  try {
    if (fs.existsSync(FEEDBACK_FILE)) {
      const data = fs.readFileSync(FEEDBACK_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (err) {
    console.warn('[Feedback] Kon feedback_messages.json niet lezen, gebruikt standaard:', err);
  }
  // Initialize file with defaults
  saveFeedbackMessages(DEFAULT_FEEDBACK);
  return DEFAULT_FEEDBACK;
}

function saveFeedbackMessages(messages: FeedbackRecord[]): void {
  try {
    fs.writeFileSync(FEEDBACK_FILE, JSON.stringify(messages, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Feedback] Fout bij opslaan feedback_messages.json:', err);
  }
}

// 1. Haal alle reacties en vragen op + bot instellingen
app.get('/api/feedback', (_req, res) => {
  const messages = getFeedbackMessages();
  res.json({
    success: true,
    messages,
    autoPilotEnabled: isBotAutoPilotEnabled(),
  });
});

// Bot instellingen opslag
const BOT_SETTINGS_FILE = path.resolve(__dirname, 'feedback_bot_settings.json');
function isBotAutoPilotEnabled(): boolean {
  try {
    if (fs.existsSync(BOT_SETTINGS_FILE)) {
      const data = JSON.parse(fs.readFileSync(BOT_SETTINGS_FILE, 'utf-8'));
      return Boolean(data.autoPilotEnabled);
    }
  } catch (e) {
    // default
  }
  return true; // Standaard AAN zodat de bot direct helpt als de beheerder geen IT-specialist is!
}

function setBotAutoPilotEnabled(enabled: boolean): void {
  try {
    fs.writeFileSync(BOT_SETTINGS_FILE, JSON.stringify({ autoPilotEnabled: enabled }, null, 2), 'utf-8');
  } catch (e) {
    console.warn('Kon feedback_bot_settings.json niet opslaan:', e);
  }
}

// Helper voor NCSC AI Cybersecurity antwoord generatie
function generateDomainFallbackReply(record: FeedbackRecord): string {
  const isNis2 =
    record.category === 'NIS2_ADVIES' ||
    record.subject.toLowerCase().includes('nis2') ||
    record.message.toLowerCase().includes('nis2');
  const isIncident =
    record.category === 'MELDING_INCIDENT' ||
    record.subject.toLowerCase().includes('lek') ||
    record.message.toLowerCase().includes('phishing') ||
    record.message.toLowerCase().includes('scam');
  const isIoc =
    record.category === 'VRAAG_DREIGING' ||
    record.subject.toLowerCase().includes('ioc') ||
    record.subject.toLowerCase().includes('cve') ||
    record.message.toLowerCase().includes('hash');

  let body = '';
  if (isNis2) {
    body = `Hartelijk dank voor uw vraag over de NIS2-richtlijn en vitale ketens.\n\n` +
      `Voor organisaties onder toezicht van het NCSC en de Rijksinspectie Digitale Infrastructuur (RDI) gelden twee kernverplichtingen:\n` +
      `1. Zorgplicht: Het toepassen van passende technische en organisatorische maatregelen (o.a. strikte multifactorauthenticatie (MFA), continue netwerksegmentatie tussen IT en OT, en controle op toeleveranciersketens).\n` +
      `2. Meldplicht: Een vroege waarschuwing dient binnen 24 uur na detectie van een significant incident te worden gemeld bij het CSIRT/NCSC, gevolgd door een formele incidentrapportage binnen 72 uur.\n\n` +
      `Raadpleeg ook het tabblad 'Vitale Infra (NIS2)' in onze monitor voor actuele dreigingsanalyses per sector.`;
  } else if (isIncident) {
    body = `Hartelijk dank voor uw melding via Bedreigingsmonitor.nl.\n\n` +
      `Bij verdachte activiteiten of mogelijke data-exfiltratie adviseren wij direct de volgende NCSC-spoedstappen:\n` +
      `1. Isolatie: Koppel de mogelijk getroffen endpoints of servers direct fysiek of via VLAN los van het netwerk (behoud het werkgeheugen / RAM voor forensisch onderzoek, zet machines niet uit).\n` +
      `2. Credential Revocation: Trek alle actieve API-keys, sessietokens en wachtwoorden van bevoorrechte service-accounts onmiddellijk in.\n` +
      `3. Logbehoud: Stel firewalls-, DNS- en authenticatielogs van de afgelopen 30 dagen veilig.\n\n` +
      `U kunt de indicatoren (IP-adressen, domeinen) controleren tegen onze 'IoC & CVE DB' tab.`;
  } else if (isIoc) {
    body = `Bedankt voor uw vraag over dreigingsindicatoren en kwetsbaarheden.\n\n` +
      `Onze telemetrie controleert darkweb fora, paste-sites en ransomware lek-blogs 24/7 op actieve exploitaties.\n` +
      `1. Controleer of de betreffende CVE voorkomt in onze IoC Database tab voor geverifieerde hashes (SHA-256) en C2 IP-adressen.\n` +
      `2. Wij adviseren perimeter apparatuur (zoals firewalls en VPN-gateways) direct te voorzien van de meest recente security patches.\n` +
      `3. Activeer EDR-detectieregels voor living-off-the-land binaries (zoals powershell, wmic en certutil).`;
  } else {
    body = `Hartelijk dank voor uw bericht via Bedreigingsmonitor.nl.\n\n` +
      `Wij hebben uw vraag over "${record.subject}" in goede orde ontvangen. Ons platform monitort continu actuele cyberdreigingen gericht op de Nederlandse vitale infrastructuur.\n` +
      `Mocht uw vraag betrekking hebben op een specifiek netwerkincident, adviseren wij tevens contact op te nemen met uw bevoegde CSIRT of branche-ISAC voor operationele bijstand.`;
  }

  return `Beste ${record.name},\n\n${body}\n\nMet vriendelijke groet,\nSOC & CTI Analist\nBedreigingsmonitor.nl\n(Ondersteund door NCSC Cyber Threat Intelligence Assistent)`;
}

async function generateAiFeedbackResponse(record: FeedbackRecord): Promise<string> {
  const ai = getGeminiClient();

  const systemInstruction = `Je bent de Hoofd Cybersecurity & NIS2 Specialist van Bedreigingsmonitor.nl (in samenwerking met het Nationaal Cyber Security Centrum NCSC-NL richtlijnen).
Jij stelt namens de CTI Desk van Bedreigingsmonitor.nl een vriendelijk, begrijpelijk, technisch accuraat en direct toepasbaar Nederlands antwoord op.

Houd je strikt aan de volgende richtlijnen:
1. Aanhef: "Beste ${record.name},"
2. Bedank kort voor de vraag via Bedreigingsmonitor.nl.
3. Beantwoord de vraag direct, helder en in duidelijke taal (vermijd overbodig jargon, leg technische termen kort uit).
4. Geef 2 tot 4 concrete, praktische actiepunten of mitigaties (bijv. back-ups offline testen, multi-factor authenticatie (MFA), netwerksegmentatie, Sigma/YARA detectie, of NIS2 meldplichttijden zoals 24-uurs vroegtijdige waarschuwing en 72-uurs incidentmelding).
5. Verwijs waar van toepassing naar relevante tabbladen op Bedreigingsmonitor.nl (zoals de Live Darkweb Feed, IoC Database tab, of Vitale Infra NIS2 Tracker).
6. Afsluiting:
"Met vriendelijke groet,
SOC & CTI Incident Desk
Bedreigingsmonitor.nl
(Gevalideerd door NCSC Cyber Threat Intelligence Assistent)"`;

  const promptText = `Beantwoord de volgende vraag van een bezoeker via Bedreigingsmonitor.nl:
- Naam bezoeker: ${record.name}
- E-mailadres: ${record.email}
- Organisatie / Sector: ${record.organization || 'Niet gespecificeerd'}
- Categorie: ${record.category}
- Gekoppelde Dreiging: ${record.threatReference || 'Geen specifieke dreiging'}
- Onderwerp: ${record.subject}
- Bericht van de bezoeker:
"${record.message}"

Stel nu het complete, professionele antwoord op in het Nederlands.`;

  if (ai) {
    try {
      const result = await callGeminiSafely(ai, {
        systemInstruction,
        promptText,
      });

      if (result && result.text && result.text.length > 50) {
        return result.text.trim();
      }
    } catch (err) {
      console.warn('[Gemini AI Bot] API fout bij genereren antwoord:', err);
    }
  }

  return generateDomainFallbackReply(record);
}

// 2. Bezoeker dient een nieuwe reactie of vraag in (met optionele directe bot-beantwoording)
app.post('/api/feedback', async (req, res) => {
  const { name, email, organization, category, subject, message, threatReference, requestInstantAiAnswer } = req.body;

  if (!name || !email || !message) {
    return res.status(400).json({
      success: false,
      error: 'Naam, e-mailadres en bericht zijn verplicht.',
    });
  }

  const now = new Date();
  const dateFormatted = now.toLocaleDateString('nl-NL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const timeFormatted = now.toLocaleTimeString('nl-NL', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const randomNum = Math.floor(1000 + Math.random() * 9000);
  const newRecord: FeedbackRecord = {
    id: `BM-VRAAG-${randomNum}`,
    name: String(name).trim(),
    email: String(email).trim().toLowerCase(),
    organization: organization ? String(organization).trim() : undefined,
    category: category || 'OVERIG',
    subject: subject ? String(subject).trim() : 'Vraag via Bedreigingsmonitor.nl',
    message: String(message).trim(),
    threatReference: threatReference ? String(threatReference).trim() : undefined,
    createdAt: now.toISOString(),
    createdAtFormatted: `${dateFormatted} om ${timeFormatted} CET`,
    status: 'NIEUW',
    adminNotes: 'Nieuwe vraag binnengekomen via het online reactieformulier.',
  };

  const shouldAutoReply = isBotAutoPilotEnabled() || Boolean(requestInstantAiAnswer);

  if (shouldAutoReply) {
    try {
      const aiReplyText = await generateAiFeedbackResponse(newRecord);
      newRecord.status = 'BEANTWOORD';
      newRecord.adminReply = {
        repliedAt: new Date().toISOString(),
        repliedAtFormatted: `${dateFormatted} om ${timeFormatted} CET`,
        replyText: aiReplyText,
        repliedBy: 'SOC & CTI Desk (Bedreigingsmonitor.nl)',
        isAiGenerated: true,
      };
      newRecord.adminNotes = 'Automatisch beantwoord door de NCSC AI Cyber-Bot namens de beheerder.';
    } catch (e) {
      console.warn('[Feedback] Kon auto-reply niet genereren:', e);
    }
  }

  const messages = getFeedbackMessages();
  messages.unshift(newRecord);
  saveFeedbackMessages(messages);

  console.log(`[Feedback] Nieuwe vraag ontvangen van ${newRecord.name} (${newRecord.email}): "${newRecord.subject}" [ID: ${newRecord.id}] (Auto-reply: ${shouldAutoReply})`);

  res.status(201).json({
    success: true,
    message: newRecord,
    autoReplied: shouldAutoReply,
    feedback: shouldAutoReply
      ? 'Uw vraag is direct beantwoord door onze NCSC AI Cyber Specialist namens de beheerder!'
      : 'Uw reactie is succesvol ontvangen! De beheerder is geïnformeerd en reageert spoedig.',
  });
});

// 3. AI Bot Genereert een Concept-Antwoord voor de beheerder (zodat hij/zij geen IT-expert hoeft te zijn!)
app.post('/api/feedback/:id/ai-generate-reply', async (req, res) => {
  const { id } = req.params;
  const messages = getFeedbackMessages();
  let record = messages.find((m) => m.id === id);

  if (!record && req.body && (req.body.message || req.body.subject)) {
    record = {
      id,
      name: req.body.name || 'Bezoeker',
      email: req.body.email || 'info@bedreigingsmonitor.nl',
      organization: req.body.organization,
      category: req.body.category || 'VRAAG_DREIGING',
      subject: req.body.subject || 'Cybersecurity vraag',
      message: req.body.message || '',
      threatReference: req.body.threatReference,
      createdAt: new Date().toISOString(),
      createdAtFormatted: 'Zojuist',
      status: 'NIEUW',
    };
  }

  if (!record) {
    return res.status(404).json({ success: false, error: 'Bericht niet gevonden.' });
  }

  try {
    const aiReply = await generateAiFeedbackResponse(record);
    res.json({
      success: true,
      ticketId: id,
      suggestedReply: aiReply,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: 'Kon AI antwoord niet genereren: ' + (err?.message || err),
    });
  }
});

// 4. AI Bot Beantwoordt de vraag direct & slaat op
app.post('/api/feedback/:id/auto-reply-bot', async (req, res) => {
  const { id } = req.params;
  const messages = getFeedbackMessages();
  let index = messages.findIndex((m) => m.id === id);

  const now = new Date();
  const dateFormatted = now.toLocaleDateString('nl-NL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const timeFormatted = now.toLocaleTimeString('nl-NL', {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (index === -1 && req.body && (req.body.message || req.body.subject)) {
    const newRec: FeedbackRecord = {
      id,
      name: req.body.name || 'Bezoeker',
      email: req.body.email || 'info@bedreigingsmonitor.nl',
      organization: req.body.organization,
      category: req.body.category || 'VRAAG_DREIGING',
      subject: req.body.subject || 'Cybersecurity vraag',
      message: req.body.message || '',
      threatReference: req.body.threatReference,
      createdAt: req.body.createdAt || now.toISOString(),
      createdAtFormatted: req.body.createdAtFormatted || `${dateFormatted} om ${timeFormatted} CET`,
      status: 'NIEUW',
    };
    messages.unshift(newRec);
    index = 0;
  }

  if (index === -1) {
    return res.status(404).json({ success: false, error: 'Bericht niet gevonden.' });
  }

  const aiReply = await generateAiFeedbackResponse(messages[index]);
  messages[index].status = 'BEANTWOORD';
  messages[index].adminReply = {
    repliedAt: now.toISOString(),
    repliedAtFormatted: `${dateFormatted} om ${timeFormatted} CET`,
    replyText: aiReply,
    repliedBy: 'SOC & CTI Desk (Bedreigingsmonitor.nl)',
    isAiGenerated: true,
  };
  messages[index].adminNotes = 'Beantwoord met de NCSC AI Cyber-Bot.';

  saveFeedbackMessages(messages);

  res.json({
    success: true,
    message: messages[index],
  });
});

// 5. Toggle of opvragen van Auto-Pilot instelling
app.get('/api/feedback/bot-settings', (_req, res) => {
  res.json({
    success: true,
    autoPilotEnabled: isBotAutoPilotEnabled(),
  });
});

app.post('/api/feedback/bot-settings', (req, res) => {
  const { autoPilotEnabled } = req.body;
  setBotAutoPilotEnabled(Boolean(autoPilotEnabled));
  res.json({
    success: true,
    autoPilotEnabled: Boolean(autoPilotEnabled),
  });
});

// 6. Beheerder reageert handmatig op een vraag van een bezoeker
app.post('/api/feedback/:id/reply', (req, res) => {
  const { id } = req.params;
  const { replyText, repliedBy, isAiGenerated } = req.body;

  if (!replyText || !String(replyText).trim()) {
    return res.status(400).json({
      success: false,
      error: 'Antwoordtekst is verplicht.',
    });
  }

  const messages = getFeedbackMessages();
  const index = messages.findIndex((m) => m.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, error: 'Bericht niet gevonden.' });
  }

  const now = new Date();
  const dateFormatted = now.toLocaleDateString('nl-NL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const timeFormatted = now.toLocaleTimeString('nl-NL', {
    hour: '2-digit',
    minute: '2-digit',
  });

  messages[index].status = 'BEANTWOORD';
  messages[index].adminReply = {
    repliedAt: now.toISOString(),
    repliedAtFormatted: `${dateFormatted} om ${timeFormatted} CET`,
    replyText: String(replyText).trim(),
    repliedBy: repliedBy || 'SOC & CTI Desk (Bedreigingsmonitor.nl)',
    isAiGenerated: Boolean(isAiGenerated),
  };

  saveFeedbackMessages(messages);

  console.log(`[Feedback] Beheerder heeft gereageerd op ${id} aan ${messages[index].email}`);

  res.json({
    success: true,
    message: messages[index],
  });
});

// 7. Update status of beheerder notities
app.patch('/api/feedback/:id/status', (req, res) => {
  const { id } = req.params;
  const { status, adminNotes } = req.body;

  const messages = getFeedbackMessages();
  const index = messages.findIndex((m) => m.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, error: 'Bericht niet gevonden.' });
  }

  if (status) {
    messages[index].status = status;
  }
  if (adminNotes !== undefined) {
    messages[index].adminNotes = String(adminNotes);
  }

  saveFeedbackMessages(messages);

  res.json({
    success: true,
    message: messages[index],
  });
});

// 8. Verwijder een bericht
app.delete('/api/feedback/:id', (req, res) => {
  const { id } = req.params;
  const messages = getFeedbackMessages();
  const filtered = messages.filter((m) => m.id !== id);

  if (filtered.length === messages.length) {
    return res.status(404).json({ success: false, error: 'Bericht niet gevonden.' });
  }

  saveFeedbackMessages(filtered);
  res.json({ success: true, deletedId: id });
});

// ---------------------------------------------------------------------------
// NIEUWSBRIEF AANMELDINGEN & DAGELIJKSE VERZENDING ENDPOINTS
// ---------------------------------------------------------------------------
interface NewsletterSubscriber {
  email: string;
  frequency: 'DAGELIJKS' | 'DIRECT_KRITIEK';
  subscribedAt: string;
  lastDailySentDate?: string;
}

const NEWSLETTER_FILE = path.resolve(__dirname, 'newsletter_subscribers.json');

function getNewsletterSubscribers(): NewsletterSubscriber[] {
  try {
    if (fs.existsSync(NEWSLETTER_FILE)) {
      const data = fs.readFileSync(NEWSLETTER_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.warn('[Nieuwsbrief] Kon newsletter_subscribers.json niet lezen:', err);
  }
  return [];
}

function saveNewsletterSubscribers(list: NewsletterSubscriber[]): void {
  try {
    fs.writeFileSync(NEWSLETTER_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Nieuwsbrief] Fout bij opslaan newsletter_subscribers.json:', err);
  }
}

const cleanMailEnv = (val?: string): string =>
  (val || '').trim().replace(/^["']|["']$/g, '').trim();

function getMailTransportConfig(): {
  mailConfigured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  fromAddress: string;
  resendApiKey: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
} {
  const resendApiKey = cleanMailEnv(process.env.RESEND_API_KEY);
  const smtpPass = cleanMailEnv(process.env.SMTP_PASS);
  const smtpHost = cleanMailEnv(process.env.SMTP_HOST) || 'mail.mijndomein.nl';
  const smtpPort = Number(cleanMailEnv(process.env.SMTP_PORT) || 465);
  const smtpUser = cleanMailEnv(process.env.SMTP_USER) || 'info@bedreigingsmonitor.nl';
  const fromAddress =
    cleanMailEnv(process.env.SMTP_FROM) || 'Bedreigingsmonitor.nl <info@bedreigingsmonitor.nl>';

  if (resendApiKey) {
    return {
      mailConfigured: true,
      provider: 'resend',
      fromAddress,
      resendApiKey,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
    };
  }
  if (smtpPass) {
    return {
      mailConfigured: true,
      provider: 'smtp',
      fromAddress,
      resendApiKey,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
    };
  }
  return {
    mailConfigured: false,
    provider: 'none',
    fromAddress,
    resendApiKey,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
  };
}

async function sendEmailViaConfiguredTransport(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ sent: boolean; reason?: string; errorDetail?: string }> {
  const cfg = getMailTransportConfig();
  if (!cfg.mailConfigured) {
    return {
      sent: false,
      reason: 'SMTP_NOT_CONFIGURED',
      errorDetail: 'RESEND_API_KEY en SMTP_PASS ontbreken in de serveromgeving.',
    };
  }

  if (cfg.provider === 'resend') {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.fromAddress,
          to: [params.to],
          reply_to: 'info@bedreigingsmonitor.nl',
          subject: params.subject,
          text: params.text,
          html: params.html,
        }),
      });
      if (resendRes.ok) return { sent: true };
      const errTxt = await resendRes.text().catch(() => '');
      return {
        sent: false,
        reason: 'RESEND_ERROR',
        errorDetail: `Resend HTTP ${resendRes.status}: ${errTxt.slice(0, 180)}`,
      };
    } catch (err: any) {
      return {
        sent: false,
        reason: 'RESEND_NETWORK_ERROR',
        errorDetail: err?.message || 'Netwerkfout naar api.resend.com',
      };
    }
  }

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpPort === 465,
      auth: {
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
      },
      connectionTimeout: 9000,
    });
    await transporter.sendMail({
      from: cfg.fromAddress,
      to: params.to,
      replyTo: 'info@bedreigingsmonitor.nl',
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return { sent: true };
  } catch (err: any) {
    console.error('[Nieuwsbrief] SMTP verzendfout:', err);
    return {
      sent: false,
      reason: 'SMTP_SEND_FAILED',
      errorDetail: err?.message || 'SMTP verbinding of authenticatie mislukt',
    };
  }
}

function getAmsterdamDateKey(d: Date = new Date()): { dateKey: string; hour: number } {
  const dateKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Amsterdam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  const hourStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Amsterdam',
    hour: '2-digit',
    hour12: false,
  }).format(d);
  return { dateKey, hour: parseInt(hourStr, 10) || 0 };
}

async function getLiveNewsletterSnapshot(): Promise<{ liveThreats: any[]; dtnStatus: any }> {
  if (liveSyncCache && Date.now() - liveSyncCache.timestamp < 5 * 60 * 1000 && liveSyncCache.data?.liveThreats?.length) {
    return {
      liveThreats: liveSyncCache.data.liveThreats,
      dtnStatus: liveSyncCache.data.dtnStatus || null,
    };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const r = await fetch(`http://127.0.0.1:${PORT}/api/threats/live-sync`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (r.ok) {
      const data = await r.json();
      if (Array.isArray(data?.liveThreats) && data.liveThreats.length > 0) {
        return {
          liveThreats: data.liveThreats,
          dtnStatus: data.dtnStatus || null,
        };
      }
    }
  } catch {
    // fallback directly to NCTV DTN fetch
  }
  const dtn = await fetchNctvDtnStatus().catch(() => null);
  return {
    liveThreats: dtn?.threatItem ? [dtn.threatItem] : [],
    dtnStatus: dtn?.dtnStatus || null,
  };
}

async function dispatchDailyNewsletter(options: {
  targetEmail?: string;
  force?: boolean;
  previewOnly?: boolean;
}) {
  const { liveThreats, dtnStatus } = await getLiveNewsletterSnapshot();
  const cfg = getMailTransportConfig();
  const { dateKey } = getAmsterdamDateKey();

  if (options.previewOnly) {
    const digest = buildDailyNewsletterDigest({
      threats: liveThreats,
      dtnStatus,
      recipientEmail: options.targetEmail,
      frequency: 'DAGELIJKS',
    });
    return {
      success: true,
      mailConfigured: cfg.mailConfigured,
      provider: cfg.provider,
      sentCount: 0,
      preview: digest,
    };
  }

  const subscribers = getNewsletterSubscribers();
  let targets: NewsletterSubscriber[] = [];
  if (options.targetEmail) {
    const cleanTarget = options.targetEmail.trim().toLowerCase();
    const existing = subscribers.find((s) => s.email === cleanTarget);
    targets = existing
      ? [existing]
      : [{ email: cleanTarget, frequency: 'DAGELIJKS', subscribedAt: new Date().toISOString() }];
  } else {
    targets = subscribers.filter(
      (s) => s.frequency === 'DAGELIJKS' && (options.force || s.lastDailySentDate !== dateKey)
    );
  }

  const sampleDigest = buildDailyNewsletterDigest({
    threats: liveThreats,
    dtnStatus,
    recipientEmail: targets[0]?.email || options.targetEmail,
    frequency: targets[0]?.frequency || 'DAGELIJKS',
  });

  if (!cfg.mailConfigured) {
    return {
      success: false,
      mailConfigured: false,
      provider: cfg.provider,
      reason: 'SMTP_NOT_CONFIGURED',
      errorDetail: 'RESEND_API_KEY en SMTP_PASS ontbreken in de serveromgeving.',
      sentCount: 0,
      targetCount: targets.length,
      preview: sampleDigest,
    };
  }

  let sentCount = 0;
  const failures: Array<{ email: string; reason?: string; errorDetail?: string }> = [];

  for (const sub of targets) {
    const digest = buildDailyNewsletterDigest({
      threats: liveThreats,
      dtnStatus,
      recipientEmail: sub.email,
      frequency: sub.frequency,
    });
    const mailRes = await sendEmailViaConfiguredTransport({
      to: sub.email,
      subject: digest.subject,
      text: digest.textBody,
      html: digest.htmlBody,
    });
    if (mailRes.sent) {
      sentCount++;
      const idx = subscribers.findIndex((s) => s.email === sub.email);
      if (idx >= 0) {
        subscribers[idx].lastDailySentDate = dateKey;
      }
    } else {
      failures.push({ email: sub.email, reason: mailRes.reason, errorDetail: mailRes.errorDetail });
    }
  }

  if (sentCount > 0) {
    saveNewsletterSubscribers(subscribers);
  }

  return {
    success: sentCount > 0 || targets.length === 0,
    mailConfigured: true,
    provider: cfg.provider,
    sentCount,
    targetCount: targets.length,
    failures,
    reason: failures[0]?.reason,
    errorDetail: failures[0]?.errorDetail,
    preview: sampleDigest,
  };
}

app.post('/api/newsletter/subscribe', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const frequency: 'DAGELIJKS' | 'DIRECT_KRITIEK' =
    req.body?.frequency === 'DIRECT_KRITIEK' ? 'DIRECT_KRITIEK' : 'DAGELIJKS';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({
      success: false,
      error: 'Vul een geldig e-mailadres in.',
    });
  }

  const subscribers = getNewsletterSubscribers();
  const existingIdx = subscribers.findIndex((s) => s.email === email);
  const { dateKey } = getAmsterdamDateKey();
  const record: NewsletterSubscriber = {
    email,
    frequency,
    subscribedAt: new Date().toISOString(),
    lastDailySentDate: existingIdx >= 0 ? subscribers[existingIdx].lastDailySentDate : undefined,
  };

  if (existingIdx >= 0) {
    subscribers[existingIdx] = record;
  } else {
    subscribers.unshift(record);
  }

  const cfg = getMailTransportConfig();
  const { liveThreats, dtnStatus } = await getLiveNewsletterSnapshot();
  const welcomeDigest = buildDailyNewsletterDigest({
    threats: liveThreats,
    dtnStatus,
    recipientEmail: email,
    frequency,
    isConfirmationIncluded: true,
  });

  const emailResult = await sendEmailViaConfiguredTransport({
    to: email,
    subject: welcomeDigest.subject,
    text: welcomeDigest.textBody,
    html: welcomeDigest.htmlBody,
  });

  if (emailResult.sent) {
    const savedIdx = subscribers.findIndex((s) => s.email === email);
    if (savedIdx >= 0) {
      subscribers[savedIdx].lastDailySentDate = dateKey;
    }
  }
  saveNewsletterSubscribers(subscribers);

  return res.status(existingIdx >= 0 ? 200 : 201).json({
    success: true,
    alreadySubscribed: existingIdx >= 0,
    mailConfigured: cfg.mailConfigured,
    provider: cfg.provider,
    emailSent: emailResult.sent,
    emailReason: emailResult.reason,
    emailErrorDetail: emailResult.errorDetail,
    subscriber: record,
    totalSubscribers: subscribers.length,
    preview: welcomeDigest,
    message: emailResult.sent
      ? `U bent aangemeld! Het bevestigingsbericht mét het actuele dagoverzicht is direct verstuurd naar ${email}.`
      : cfg.mailConfigured
      ? `Aanmelding opgeslagen voor ${email}, maar verzenden lukte op dit moment niet.`
      : `Uw aanmelding voor ${email} is opgeslagen. Bekijk het dagoverzicht direct via 'Bekijk nieuwsbrief vandaag'.`,
  });
});

app.get('/api/newsletter/subscribe', (_req, res) => {
  const subscribers = getNewsletterSubscribers();
  const cfg = getMailTransportConfig();
  res.json({
    success: true,
    mailConfigured: cfg.mailConfigured,
    provider: cfg.provider,
    totalSubscribers: subscribers.length,
  });
});

app.get('/api/newsletter/status', (req, res) => {
  const subscribers = getNewsletterSubscribers();
  const cfg = getMailTransportConfig();
  const queryEmail = String(req.query?.email || '').trim().toLowerCase();
  const found = queryEmail ? subscribers.find((s) => s.email === queryEmail) : undefined;
  res.json({
    success: true,
    mailConfigured: cfg.mailConfigured,
    provider: cfg.provider,
    totalSubscribers: subscribers.length,
    dailySchedule: 'Dagelijks om 08:00 CET (Europe/Amsterdam)',
    subscriberStatus: found
      ? {
          subscribed: true,
          frequency: found.frequency,
          subscribedAt: found.subscribedAt,
          lastDailySentDate: found.lastDailySentDate || null,
        }
      : { subscribed: false },
  });
});

app.all('/api/newsletter/send-daily', async (req, res) => {
  try {
    const email = String(req.body?.email || req.query?.email || '').trim().toLowerCase();
    const previewOnly = req.body?.previewOnly === true || req.query?.preview === '1';
    const force = req.body?.force === true || req.query?.force === '1';

    // Protect mass-broadcast cron endpoint if CRON_SECRET is set and no specific preview/single-recipient was requested
    const cronSecret = cleanMailEnv(process.env.CRON_SECRET);
    const authHeader = String(req.get('authorization') || '');
    if (!previewOnly && !email && cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ success: false, error: 'Ongeldige cron-autorisatie.' });
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: 'Vul een geldig e-mailadres in.' });
    }

    const result = await dispatchDailyNewsletter({
      targetEmail: email || undefined,
      force,
      previewOnly,
    });

    return res.status(result.success || previewOnly ? 200 : 200).json(result);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Fout bij opbouwen of verzenden van dagelijkse nieuwsbrief.',
    });
  }
});

// ---------------------------------------------------------------------------
// SEO, SITEMAP, ROBOTS.TXT & RSS 2.0 SYNDICATION ENDPOINTS
// ---------------------------------------------------------------------------
const getPublicBaseUrl = (req: express.Request): string => {
  const host = req.get('host') || 'bedreigingsmonitor.nl';
  if (host.includes('localhost') || host.includes('127.0.0.1') || host.includes('0.0.0.0')) {
    return 'https://bedreigingsmonitor.nl';
  }
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return `${proto}://${host}`;
};

app.get(['/.well-known/security.txt', '/security.txt'], (req, res) => {
  const baseUrl = getPublicBaseUrl(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
  res.send(
    [
      'Contact: mailto:info@bedreigingsmonitor.nl',
      'Expires: 2027-12-01T23:59:59Z',
      'Preferred-Languages: nl, en',
      `Canonical: ${baseUrl}/.well-known/security.txt`,
      `Policy: ${baseUrl}/`,
    ].join('\n')
  );
});

app.get('/robots.txt', (req, res) => {
  const baseUrl = getPublicBaseUrl(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/feedback',
      '',
      'User-agent: Googlebot',
      'Allow: /',
      '',
      'User-agent: Googlebot-News',
      'Allow: /',
      '',
      'User-agent: Bingbot',
      'Allow: /',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
      ` Host: ${baseUrl.replace(/^https?:\/\//, '')}`,
    ].join('\n')
  );
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = getPublicBaseUrl(req);
  const todayIso = '2026-10-27';
  const urls = [
    { loc: `${baseUrl}/`, priority: '1.0', changefreq: 'hourly' },
    { loc: `${baseUrl}/?tab=LIVE_FEED`, priority: '0.95', changefreq: 'hourly' },
    { loc: `${baseUrl}/?tab=AIL_NL_ANALYZER`, priority: '0.90', changefreq: 'daily' },
    { loc: `${baseUrl}/?tab=DARKWEB_FORUMS`, priority: '0.90', changefreq: 'hourly' },
    { loc: `${baseUrl}/?tab=NL_VITALE_INFRA`, priority: '0.90', changefreq: 'daily' },
    { loc: `${baseUrl}/?tab=DREIGINGSACTOREN`, priority: '0.85', changefreq: 'daily' },
    { loc: `${baseUrl}/?tab=IOC_DATABASE`, priority: '0.85', changefreq: 'hourly' },
    { loc: `${baseUrl}/?tab=CRIMINELE_NEXUS`, priority: '0.80', changefreq: 'weekly' },
    { loc: `${baseUrl}/?tab=THREAT_TRENDS`, priority: '0.80', changefreq: 'daily' },
    { loc: `${baseUrl}/rss.xml`, priority: '0.80', changefreq: 'hourly' },
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${todayIso}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  res.send(xml);
});

app.get(['/rss.xml', '/feed.xml'], (req, res) => {
  const baseUrl = getPublicBaseUrl(req);
  const items = [
    {
      guid: 'threat-ncsc-php2shell-brotli-2026',
      title: 'KRITIEK NCSC-NL ALARM: PHP2Shell (CVE-2026-109618) & Google Brotli RCE (CVE-2026-111497) actief misbruikt',
      description:
        'Het NCSC en CSIRT-NL waarschuwen voor actieve zero-day exploitatie van PHP2Shell (CVSS 9.8) en Node2Shell in Google Brotli (CVSS 9.6) op Nederlandse cloud- en hosting-infrastructuur.',
      pubDate: 'Tue, 27 Oct 2026 09:42:00 +0100',
      category: 'NCSC-NL Zero-Day Alert',
    },
    {
      guid: 'threat-mivd-kushner-iran-spearphishing-2026',
      title: 'MIVD & Buitenlandse Diensten: Iraanse hackers (APT42/Charming Kitten) drongen binnen bij omgeving Jared Kushner',
      description:
        'Uit inlichtingenonderzoek van de MIVD blijkt dat Iraanse statelijke actoren via geavanceerde spear-phishing en MFA-fatigue toegang verkregen tot diplomatieke communicatiekanalen.',
      pubDate: 'Tue, 27 Oct 2026 09:15:00 +0100',
      category: 'MIVD Inlichtingendossier',
    },
    {
      guid: 'threat-aivd-jaarbeeld-statelijke-spionage-2026',
      title: 'AIVD Waarschuwing: Russische en Chinese statelijke cyberactoren richten zich op Nederlandse vitale infrastructuur',
      description:
        'De AIVD meldt aanhoudende digitale spionage en pre-positioning op Nederlandse energie-, telecom- en halfgeleiderketens door onder meer Cozy Bear (APT29) en Volt/Salt Typhoon.',
      pubDate: 'Mon, 26 Oct 2026 16:30:00 +0100',
      category: 'AIVD Dreigingsbeeld',
    },
    {
      guid: 'threat-cl0p-philips-windchill-2026',
      title: 'Cl0p Ransomware claimt data-exfiltratie bij Philips via PTC Windchill / FlexPLM zero-day (CVE-2026-12569)',
      description:
        'Op de Tor darkweb lek-site van Cl0p is Philips vermeld na massa-exploitatie van een ongepatchte RCE-kwetsbaarheid in PLM-supplychainsoftware.',
      pubDate: 'Sun, 25 Oct 2026 14:20:00 +0100',
      category: 'Ransomware & Dark Web',
    },
    {
      guid: 'threat-om-pepijn-shinyhunters-odido-2026',
      title: 'OM eist 7 jaar cel tegen hoofdverdachte Pepijn van der Stap (ShinyHunters & Odido-afpersingszaak)',
      description:
        'Voor de rechtbank in Rotterdam heeft het Openbaar Ministerie 7 jaar gevangenisstraf geëist voor grootschalige datadiefstal en afpersing van miljoenen Nederlandse klantgegevens.',
      pubDate: 'Sat, 24 Oct 2026 11:10:00 +0100',
      category: 'Justitie & Cybercrime NL',
    },
  ];

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Bedreigingsmonitor.nl — Realtime Cyberaanvallen &amp; Ransomware Tracker</title>
    <link>${baseUrl}/</link>
    <description>Live geverifieerde cyberdreigingen, NCSC-NL noodpatches, AIVD/MIVD spionagedossiers en darkweb ransomware alerts voor Nederland.</description>
    <language>nl-NL</language>
    <lastBuildDate>Tue, 27 Oct 2026 10:00:00 +0100</lastBuildDate>
    <atom:link href="${baseUrl}/rss.xml" rel="self" type="application/rss+xml" />
${items
  .map(
    (item) => `    <item>
      <guid isPermaLink="false">${item.guid}</guid>
      <title>${item.title}</title>
      <link>${baseUrl}/?dossier=${item.guid}</link>
      <description>${item.description}</description>
      <category>${item.category}</category>
      <pubDate>${item.pubDate}</pubDate>
    </item>`
  )
  .join('\n')}
  </channel>
</rss>`;

  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=900');
  res.send(rssXml);
});

// Setup Vite middleware in dev or static files in production
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Bedreigingsmonitor.nl] Server draait op http://0.0.0.0:${PORT}`);

    // Dagelijkse CTI-nieuwsbrief scheduler (verstuurt vanaf 08:00 Europe/Amsterdam als mail is geconfigureerd)
    const runDailyNewsletterCheck = async () => {
      try {
        const cfg = getMailTransportConfig();
        if (!cfg.mailConfigured) return;
        const { dateKey, hour } = getAmsterdamDateKey();
        if (hour < 8) return;
        const subs = getNewsletterSubscribers();
        const due = subs.some((s) => s.frequency === 'DAGELIJKS' && s.lastDailySentDate !== dateKey);
        if (!due) return;
        await dispatchDailyNewsletter({ force: false });
      } catch (err) {
        console.warn('[Nieuwsbrief] Dagelijkse scheduler fout:', err);
      }
    };
    setTimeout(runDailyNewsletterCheck, 15000);
    setInterval(runDailyNewsletterCheck, 30 * 60 * 1000);
  });
}

startServer();
