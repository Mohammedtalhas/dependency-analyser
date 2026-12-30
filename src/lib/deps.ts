/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Finding } from '../components/ui';

export class ParseError extends Error {}
type Json = any;

export type Format = 'npm' | 'pub-lock' | 'pub-deps';

export interface Dep {
  /** Unique per installed copy: the install path for npm, the name for Dart. */
  id: string;
  name: string;
  version: string;
  direct: boolean;
  dev: boolean;
  source: 'registry' | 'git' | 'path' | 'sdk' | 'other';
  overridden?: boolean;
  installScript?: boolean;
  deprecated?: string;
  license?: string;
  /** Ids of the packages that need this copy; `''` is the project itself. */
  requiredBy: string[];
}

export interface Graph {
  format: Format;
  project: string;
  deps: Dep[];
  /** False when the file lists packages without saying who needs them. */
  hasEdges: boolean;
}

const isObj = (v: unknown): v is Record<string, Json> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseDeps(text: string): Graph {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (trimmed.startsWith('{')) {
    let json: Json;
    try {
      json = JSON.parse(trimmed);
    } catch {
      throw new ParseError('This file starts like JSON but is not valid JSON.');
    }
    if (isObj(json.packages) && json.lockfileVersion) return parseNpm(json);
    if (json.lockfileVersion && isObj(json.dependencies)) return parseNpm({ ...json, packages: flattenV1(json) });
    if (Array.isArray(json.packages) && typeof json.root === 'string') return parsePubDeps(json);
    if (json.dependencies || json.devDependencies)
      throw new ParseError('This looks like package.json. Open package-lock.json instead; it lists what is really installed.');
  } else {
    if (/^packages:\s*$/m.test(trimmed) && /^\s{4}dependency:/m.test(trimmed)) return parsePubLock(trimmed);
    if (/^(environment|dependencies):/m.test(trimmed) && /^name:/m.test(trimmed))
      throw new ParseError('This looks like pubspec.yaml. Open pubspec.lock instead; it lists what is really installed.');
  }
  throw new ParseError('Unrecognised file. Open a package-lock.json, a pubspec.lock, or the output of "dart pub deps --json".');
}

// -------------------------------------------------------------------- npm

/** Turn npm 6's nested `dependencies` into the flat `packages` map used since npm 7. */
function flattenV1(lock: Json): Record<string, Json> {
  const out: Record<string, Json> = {};
  const required = new Set<string>();
  const walk = (deps: Record<string, Json>, prefix: string) => {
    for (const [name, d] of Object.entries(deps)) {
      const path = `${prefix}node_modules/${name}`;
      out[path] = { ...d, dependencies: d.requires };
      for (const r of Object.keys(isObj(d.requires) ? d.requires : {})) required.add(r);
      if (isObj(d.dependencies)) walk(d.dependencies, `${path}/`);
    }
  };
  walk(lock.dependencies, '');
  // Version 1 does not record what the project asked for, so treat packages nobody needs as direct.
  const direct = Object.keys(lock.dependencies).filter((n) => !required.has(n));
  out[''] = { name: lock.name, dependencies: Object.fromEntries(direct.map((n) => [n, '*'])) };
  return out;
}

const nameFromPath = (path: string) => path.slice(path.lastIndexOf('node_modules/') + 13);

function npmSource(p: Json): Dep['source'] {
  const r = String(p.resolved ?? '');
  if (/^git/.test(r) || /codeload\.github\.com/.test(r)) return 'git';
  if (/^file:/.test(r) || p.link) return 'path';
  return r === '' || /^https?:/.test(r) ? 'registry' : 'other';
}

function parseNpm(lock: Json): Graph {
  const pk: Record<string, Json> = lock.packages;
  const deps = new Map<string, Dep>();
  for (const [path, p] of Object.entries(pk)) {
    // Keys outside node_modules are the project and its workspaces, not installed packages.
    if (!path.includes('node_modules/')) continue;
    const target = p.link ? (pk[p.resolved] ?? {}) : p;
    deps.set(path, {
      id: path,
      name: String(p.name ?? nameFromPath(path)),
      version: String(target.version ?? 'local'),
      direct: false,
      dev: Boolean(p.dev || p.devOptional),
      source: npmSource(p),
      installScript: Boolean(p.hasInstallScript),
      deprecated: p.deprecated ? String(p.deprecated) : undefined,
      license: typeof p.license === 'string' ? p.license : undefined,
      requiredBy: [],
    });
  }
  /** Node's lookup: the nearest node_modules folder on the way up. */
  const resolve = (from: string, name: string): Dep | undefined => {
    let dir = from;
    for (;;) {
      const hit = deps.get(`${dir ? `${dir}/` : ''}node_modules/${name}`);
      if (hit) return hit;
      if (!dir) return undefined;
      const up = dir.lastIndexOf('/node_modules/');
      dir = up === -1 ? (dir.startsWith('node_modules/') || !dir.includes('/') ? '' : dir.slice(0, dir.lastIndexOf('/'))) : dir.slice(0, up);
    }
  };
  for (const [path, p] of Object.entries(pk)) {
    if (p.link) continue;
    const installed = path.includes('node_modules/');
    const names = new Set(
      ['dependencies', 'optionalDependencies', 'peerDependencies', ...(installed ? [] : ['devDependencies'])].flatMap((k) =>
        Object.keys(isObj(p[k]) ? p[k] : {}),
      ),
    );
    for (const n of names) {
      const d = resolve(path, n);
      if (!d) continue;
      if (!installed) d.direct = true;
      const by = installed ? path : '';
      if (!d.requiredBy.includes(by)) d.requiredBy.push(by);
    }
  }
  return { format: 'npm', project: String(lock.name ?? pk['']?.name ?? 'project'), deps: [...deps.values()], hasEdges: true };
}

// ------------------------------------------------------------------- Dart

const pubSource = (s: string): Dep['source'] => (s === 'hosted' ? 'registry' : s === 'git' || s === 'path' || s === 'sdk' ? s : 'other');

function parsePubDeps(json: Json): Graph {
  const list: Json[] = json.packages.filter((p: Json) => typeof p?.name === 'string');
  const root = list.find((p) => p.kind === 'root') ?? list.find((p) => p.name === json.root);
  const roots = new Set(list.filter((p) => p.kind === 'root').map((p) => p.name).concat(root ? [root.name] : []));
  const deps = new Map<string, Dep>();
  for (const p of list) {
    if (roots.has(p.name)) continue;
    deps.set(p.name, {
      id: p.name,
      name: p.name,
      version: String(p.version ?? ''),
      direct: p.kind === 'direct' || p.kind === 'dev',
      dev: p.kind === 'dev',
      source: pubSource(p.source),
      requiredBy: [],
    });
  }
  for (const p of list) for (const n of p.dependencies ?? []) deps.get(n)?.requiredBy.push(roots.has(p.name) ? '' : p.name);
  return { format: 'pub-deps', project: json.root, deps: [...deps.values()], hasEdges: true };
}

/** Reads only the fixed layout that pub writes, not YAML in general. */
function parsePubLock(text: string): Graph {
  const deps: Dep[] = [];
  let inPackages = false;
  let cur: Dep | null = null;
  const unquote = (s: string) => s.trim().replace(/^"(.*)"$/, '$1');
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) {
      inPackages = /^packages:/.test(line);
      continue;
    }
    if (!inPackages) continue;
    const name = /^ {2}(\S.*):\s*$/.exec(line);
    if (name) {
      const n = unquote(name[1]);
      cur = { id: n, name: n, version: '', direct: false, dev: false, source: 'other', requiredBy: [] };
      deps.push(cur);
      continue;
    }
    const field = /^ {4}(dependency|source|version):\s*(.+)$/.exec(line);
    if (!field || !cur) continue;
    const v = unquote(field[2]);
    if (field[1] === 'version') cur.version = v;
    else if (field[1] === 'source') cur.source = pubSource(v);
    else {
      cur.direct = /^direct/.test(v);
      cur.dev = v === 'direct dev';
      cur.overridden = v === 'direct overridden';
    }
  }
  if (!deps.length) throw new ParseError('This pubspec.lock lists no packages.');
  return { format: 'pub-lock', project: 'pubspec.lock', deps, hasEdges: false };
}

// --------------------------------------------------------------- analysis

export interface Duplicate {
  name: string;
  copies: Dep[];
  versions: string[];
}

export function duplicates(deps: Dep[]): Duplicate[] {
  const m = new Map<string, Dep[]>();
  for (const d of deps) m.set(d.name, [...(m.get(d.name) ?? []), d]);
  return [...m]
    .filter(([, c]) => c.length > 1)
    .map(([name, copies]) => ({
      name,
      copies,
      versions: [...new Set(copies.map((c) => c.version))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    }))
    .sort((a, b) => b.versions.length - a.versions.length || b.copies.length - a.copies.length || a.name.localeCompare(b.name));
}

/** Shortest chain from something the project asked for down to this package, or null if unknown. */
export function whyInstalled(graph: Graph, id: string): Dep[] | null {
  const byId = new Map(graph.deps.map((d) => [d.id, d]));
  const start = byId.get(id);
  if (!start) return null;
  const next = new Map<string, string | null>([[id, null]]);
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    const d = byId.get(queue[i])!;
    if (d.requiredBy.includes('') || d.direct) {
      const chain: Dep[] = [];
      for (let at: string | null = d.id; at !== null; at = next.get(at) ?? null) chain.push(byId.get(at)!);
      return chain;
    }
    for (const p of d.requiredBy)
      if (byId.has(p) && !next.has(p)) {
        next.set(p, d.id);
        queue.push(p);
      }
  }
  return null;
}

/** How many other packages would no longer be needed if a direct dependency were removed. */
export function onlyNeededBy(graph: Graph, id: string): number {
  const out = new Map<string, string[]>();
  for (const d of graph.deps) for (const p of d.requiredBy) out.set(p, [...(out.get(p) ?? []), d.id]);
  const reach = (skip: string | null) => {
    const seen = new Set<string>();
    const queue = graph.deps.filter((d) => d.requiredBy.includes('') && d.id !== skip).map((d) => d.id);
    while (queue.length) {
      const at = queue.pop()!;
      if (seen.has(at)) continue;
      seen.add(at);
      queue.push(...(out.get(at) ?? []).filter((x) => !seen.has(x)));
    }
    return seen;
  };
  const without = reach(id);
  return [...reach(null)].filter((x) => x !== id && !without.has(x)).length;
}

export function findings(graph: Graph): Finding[] {
  const out: Finding[] = [];
  for (const d of duplicates(graph.deps).filter((x) => x.versions.length > 1))
    out.push({
      severity: d.versions.length > 2 ? 'medium' : 'low',
      title: `${d.name} is installed in ${d.versions.length} versions`,
      detail: `${d.versions.join(', ')}. Several versions can add to bundle size; "npm dedupe" may help.`,
    });
  for (const d of graph.deps) {
    const title = `${d.name} ${d.version}`;
    if (d.deprecated) out.push({ severity: d.direct ? 'high' : 'medium', title, detail: `Deprecated: ${d.deprecated}` });
    if (d.installScript) out.push({ severity: 'low', title, detail: 'Runs a script when installed. Common for native tools, but worth knowing about.' });
    if (d.source === 'git') out.push({ severity: 'medium', title, detail: 'Comes from a git repository instead of the package registry.' });
    if (d.source === 'path' && graph.format !== 'npm')
      out.push({ severity: 'low', title, detail: 'Comes from a local folder, so it only installs where that folder exists.' });
    if (d.overridden) out.push({ severity: 'medium', title, detail: 'Forced by dependency_overrides, which skips version checks. Remove it when you can.' });
    if (graph.format !== 'npm' && /^0\.0\.|-(dev|alpha|beta|rc|pre)/.test(d.version) && d.direct && d.source === 'registry')
      out.push({ severity: 'low', title, detail: 'This is an early or pre-release version.' });
  }
  return out;
}
