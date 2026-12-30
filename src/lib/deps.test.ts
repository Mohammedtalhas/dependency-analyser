import { describe, expect, it } from 'vitest';
import { duplicates, findings, onlyNeededBy, parseDeps, whyInstalled, type Graph } from './deps';
import { sampleLock } from './sample';
import ownLock from '../../package-lock.json?raw';
import pubDeps from '../fixtures/pub-deps.json?raw';
import pubLock from '../fixtures/pubspec.lock.txt?raw';

const get = (g: Graph, id: string) => g.deps.find((d) => d.id === id)!;
const npm = (packages: object) => parseDeps(JSON.stringify({ name: 'x', lockfileVersion: 3, packages }));

describe('npm lockfiles', () => {
  it('reads a real lockfile, and every package can be explained', () => {
    const g = parseDeps(ownLock);
    expect(g.deps.length).toBeGreaterThan(50);
    expect(get(g, 'node_modules/react').direct).toBe(true);
    expect(get(g, 'node_modules/scheduler').requiredBy).toContain('node_modules/react-dom');
    expect(g.deps.filter((d) => !whyInstalled(g, d.id)).map((d) => d.id)).toEqual([]);
  });
  it('links a dependency to the nearest copy', () => {
    const g = npm({
      '': { dependencies: { a: '1', b: '1' } },
      'node_modules/a': { version: '1.0.0', dependencies: { c: '2' } },
      'node_modules/a/node_modules/c': { version: '2.0.0' },
      'node_modules/b': { version: '1.0.0', dependencies: { c: '1' } },
      'node_modules/c': { version: '1.0.0' },
    });
    expect(get(g, 'node_modules/a/node_modules/c').requiredBy).toEqual(['node_modules/a']);
    expect(get(g, 'node_modules/c').requiredBy).toEqual(['node_modules/b']);
    expect(duplicates(g.deps)).toMatchObject([{ name: 'c', versions: ['1.0.0', '2.0.0'] }]);
    expect(whyInstalled(g, 'node_modules/c')!.map((d) => d.name)).toEqual(['b', 'c']);
  });
  it('handles workspaces', () => {
    const g = npm({
      '': { workspaces: ['packages/*'] },
      'packages/app': { name: 'app', version: '1.0.0', dependencies: { c: '1' } },
      'node_modules/app': { resolved: 'packages/app', link: true },
      'node_modules/c': { version: '1.0.0' },
    });
    expect(get(g, 'node_modules/c').direct).toBe(true);
    expect(get(g, 'node_modules/app')).toMatchObject({ source: 'path', version: '1.0.0' });
  });
  it('survives circular dependencies', () => {
    const g = npm({
      '': { dependencies: { a: '1' } },
      'node_modules/a': { version: '1.0.0', dependencies: { b: '1' } },
      'node_modules/b': { version: '1.0.0', dependencies: { a: '1' } },
    });
    expect(whyInstalled(g, 'node_modules/b')!.map((d) => d.name)).toEqual(['a', 'b']);
    expect(onlyNeededBy(g, 'node_modules/a')).toBe(1);
  });
  it('reads version 1 lockfiles', () => {
    const g = parseDeps(JSON.stringify({ name: 'x', lockfileVersion: 1, dependencies: {
      a: { version: '1.0.0', requires: { b: '^2' }, dependencies: { b: { version: '2.0.0' } } },
      b: { version: '1.0.0' },
    } }));
    expect(get(g, 'node_modules/a/node_modules/b').requiredBy).toEqual(['node_modules/a']);
    expect(get(g, 'node_modules/a').direct).toBe(true);
  });
});

describe('Dart files', () => {
  it('reads real "dart pub deps --json" output', () => {
    const g = parseDeps(pubDeps);
    expect(g.deps.some((d) => d.name === 'demo')).toBe(false);
    expect(get(g, 'http')).toMatchObject({ direct: true, dev: false });
    expect(get(g, 'test')).toMatchObject({ direct: true, dev: true });
    expect(g.deps.filter((d) => !whyInstalled(g, d.id))).toEqual([]);
  });
  it('reads the matching pubspec.lock with the same packages and versions', () => {
    const list = (g: Graph) => g.deps.map((d) => `${d.name}@${d.version}`).sort();
    const lock = parseDeps(pubLock);
    expect(lock.hasEdges).toBe(false);
    expect(list(lock)).toEqual(list(parseDeps(pubDeps)));
    expect(lock.deps.every((d) => d.source === 'registry')).toBe(true);
  });
  it('flags overrides and git sources', () => {
    const g = parseDeps('packages:\n  a:\n    dependency: "direct overridden"\n    description:\n      url: "https://x.test"\n    source: git\n    version: "1.0.0"\nsdks:\n  dart: ">=3.0.0"\n');
    expect(findings(g)).toHaveLength(2);
  });
});

it('explains common wrong files', () => {
  expect(() => parseDeps('{"dependencies":{}}')).toThrow(/package-lock\.json/);
  expect(() => parseDeps('name: x\ndependencies:\n  a: 1')).toThrow(/pubspec\.lock/);
  expect(() => parseDeps('hello')).toThrow(/Unrecognised/);
  expect(() => parseDeps('{oops')).toThrow(/not valid JSON/);
});

it('sample shows duplicates and a deprecated package', () => {
  const g = parseDeps(sampleLock);
  expect(duplicates(g.deps).map((d) => d.name)).toContain('lodash');
  expect(findings(g).some((f) => f.severity === 'high')).toBe(true);
});
