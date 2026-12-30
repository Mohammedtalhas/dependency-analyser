import { useMemo, useState } from 'react';
import { Shell } from './components/Shell';
import { Card, Findings, More, Tabs, Tiles } from './components/ui';
import { duplicates, findings, onlyNeededBy, parseDeps, ParseError, whyInstalled, type Dep, type Format, type Graph } from './lib/deps';
import { sampleLock } from './lib/sample';
import { track } from './lib/analytics';

const FORMAT: Record<Format, string> = { npm: 'npm lockfile', 'pub-lock': 'pubspec.lock', 'pub-deps': 'dart pub deps' };

export default function App() {
  const [data, setData] = useState<{ name: string; graph: Graph } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = (text: string, name: string, source: 'file' | 'sample') => {
    const graph = parseDeps(text);
    setData({ name, graph });
    setError(null);
    track('report_loaded', { source, format: graph.format });
  };
  const open = async ([file]: File[]) => {
    try {
      load(await file.text(), file.name, 'file');
    } catch (e) {
      track('report_failed', { source: 'file' });
      setError(e instanceof ParseError ? e.message : `Could not read ${file.name}.`);
    }
  };
  return (
    <Shell
      accept=".json,.lock,.txt,application/json"
      meta={data ? `${data.name} · ${FORMAT[data.graph.format]}` : undefined}
      error={error}
      onDismiss={() => setError(null)}
      onFiles={open}
      onSample={() => load(sampleLock, 'Sample', 'sample')}
      prompt="Drop a lockfile here"
      help={
        <>
          <h3>Files you can open</h3>
          <dl>
            <dt>npm</dt>
            <dd>
              <code>package-lock.json</code>
            </dd>
            <dt>Flutter, Dart</dt>
            <dd>
              <code>dart pub deps --json &gt; deps.json</code> shows why each package is installed
            </dd>
            <dt>Flutter, Dart (basic)</dt>
            <dd>
              <code>pubspec.lock</code> lists packages, but not what needs them
            </dd>
          </dl>
        </>
      }
    >
      {data && <Report key={data.name + data.graph.deps.length} graph={data.graph} />}
    </Shell>
  );
}

function Report({ graph }: { graph: Graph }) {
  const { deps } = graph;
  const dupes = useMemo(() => duplicates(deps), [deps]);
  const items = useMemo(() => findings(graph), [graph]);
  const licenses = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of deps) if (d.license) m.set(d.license, (m.get(d.license) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [deps]);
  const direct = deps.filter((d) => d.direct);
  return (
    <>
      {!graph.hasEdges && (
        <div className="note">
          pubspec.lock does not record which package needs which. Open the output of <code>dart pub deps --json</code> to see
          that too.
        </div>
      )}
      <Tiles
        items={[
          { label: 'Installed', value: deps.length.toLocaleString(), note: 'Packages, counting every copy' },
          { label: 'You asked for', value: direct.length, note: `${direct.filter((d) => d.dev).length} for development` },
          { label: 'Pulled in', value: (deps.length - direct.length).toLocaleString(), note: 'By other packages' },
          ...(graph.format === 'npm' ? [{ label: 'With several versions', value: dupes.filter((d) => d.versions.length > 1).length }] : []),
        ]}
      />
      <Findings items={items} empty="No duplicate versions, deprecated packages or unusual sources found." />
      {graph.hasEdges && <Direct graph={graph} direct={direct} />}
      <Packages graph={graph} />
      {licenses.length > 0 && (
        <Card title="Licences" note="As stated by each package">
          <ul className="legend">
            {licenses.map(([name, n]) => (
              <li key={name}>
                <span className="pill">{n}</span> {name}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Direct({ graph, direct }: { graph: Graph; direct: Dep[] }) {
  const [limit, setLimit] = useState(15);
  const rows = useMemo(
    () => direct.map((d) => ({ d, only: onlyNeededBy(graph, d.id) })).sort((a, b) => b.only - a.only || a.d.name.localeCompare(b.d.name)),
    [graph, direct],
  );
  const max = Math.max(1, ...rows.map((r) => r.only));
  return (
    <Card title="What each dependency brings with it" note="Extra packages you would lose by removing it">
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Dependency</th>
              <th className="num">Extras</th>
              <th className="bar-col" />
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map(({ d, only }) => (
              <tr key={d.id}>
                <td className="wrap">
                  {d.name} <span className="muted small">{d.version}</span> {d.dev && <span className="pill">dev</span>}
                </td>
                <td className="num strong">{only}</td>
                <td className="bar-col">
                  {only > 0 && <div className="bar" style={{ height: 8, width: `${(only / max) * 100}%`, background: 'var(--series-1)' }} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <More shown={limit} total={rows.length} onMore={() => setLimit(limit + 100)} />
    </Card>
  );
}

type Filter = 'all' | 'direct' | 'multiple';

function Packages({ graph }: { graph: Graph }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(30);
  const q = query.trim().toLowerCase();
  const multiple = useMemo(() => new Set(duplicates(graph.deps).map((d) => d.name)), [graph]);
  const rows = useMemo(
    () =>
      graph.deps
        .filter((d) => (filter === 'all' || (filter === 'direct' ? d.direct : multiple.has(d.name))) && `${d.name}@${d.version}`.toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version, undefined, { numeric: true })),
    [graph, filter, q, multiple],
  );
  const options: [Filter, string][] = [['all', 'All'], ['direct', 'Asked for']];
  if (graph.format === 'npm') options.push(['multiple', 'Several copies']);
  return (
    <Card title="Packages" note={`${rows.length.toLocaleString()} shown`}>
      <div className="toolbar">
        <Tabs label="Filter packages" value={filter} onChange={setFilter} options={options} />
        <input type="search" aria-label="Search packages" placeholder="Search, e.g. lodash" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {rows.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Package</th>
                <th className="num">Version</th>
                {graph.hasEdges && <th className="why-col">Why it is installed</th>}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((d) => (
                <tr key={d.id}>
                  <td className="wrap">
                    {d.name} {d.dev && <span className="pill">dev</span>}
                  </td>
                  <td className="num wrap">{d.version}</td>
                  {graph.hasEdges && (
                    <td className="why-col wrap muted">
                      {d.direct ? 'You asked for it' : (whyInstalled(graph, d.id)?.map((x) => x.name).join(' → ') ?? 'Nothing in this file needs it')}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-note">Nothing matches.</p>
      )}
      <More shown={limit} total={rows.length} onMore={() => setLimit(limit + 100)} />
    </Card>
  );
}
