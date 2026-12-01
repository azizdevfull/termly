import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface AppInfo {
  version: string;
  mcp_server_name: string;
}

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    invoke<AppInfo>("app_info")
      .then(setInfo)
      .catch((e: unknown) => setError(String(e)));
  }, []);

  return (
    <main className="shell">
      <h1>Termly</h1>
      <p className="tagline">Agents do the work. You keep the keys.</p>
      {info && (
        <p className="meta">
          v{info.version} · MCP server <code>{info.mcp_server_name}</code>
        </p>
      )}
      {error && <p className="error">Backend unavailable: {error}</p>}
    </main>
  );
}
