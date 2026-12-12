import { get as listMiniApps } from '@api/miniapps';
import type { MiniAppManifest } from 'lynx-superapp';
import { useEffect, useState } from 'react';
import './index.css';

const Index = () => {
  const [miniapps, setMiniapps] = useState<MiniAppManifest[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listMiniApps()
      // Signed answers carry the list inside `signed` (see api/lambda/miniapps.ts).
      .then((res) =>
        setMiniapps(
          'signed' in res
            ? (JSON.parse(res.signed) as { miniapps: MiniAppManifest[] }).miniapps
            : res.miniapps,
        ),
      )
      .catch((e: unknown) => setError(String(e)));
  }, []);

  return (
    <main className="registry">
      <h1>Mini-app registry</h1>
      <p className="hint">
        The shell reads this list from <code>/api/miniapps</code>. Edit{' '}
        <code>shared/registry.ts</code> to add or change a mini-app.
      </p>
      {error && <p className="error">Could not load the registry: {error}</p>}
      {!error && !miniapps && <p>Loading…</p>}
      {miniapps && (
        <table>
          <thead>
            <tr>
              <th>Mini-app</th>
              <th>Version</th>
              <th>Modes</th>
              <th>Permissions</th>
              <th>Tags</th>
              <th>Bundle URL</th>
            </tr>
          </thead>
          <tbody>
            {miniapps.map((app) => (
              <tr key={app.id}>
                <td>
                  <span className="dot" style={{ background: app.color }} />
                  <strong>{app.name}</strong>
                  <div className="description">{app.description}</div>
                </td>
                <td>{app.version}</td>
                <td>{app.modes.join(', ')}</td>
                <td>{app.permissions.join(', ') || 'none'}</td>
                <td>{app.tags?.join(', ') || 'none'}</td>
                <td>
                  <a href={app.url}>{app.url}</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
};

export default Index;
