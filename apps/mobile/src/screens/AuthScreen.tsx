import { useState } from "react";
import { ApiClient } from "../api/client";
import { useStore } from "../state/store";

export function AuthScreen() {
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState(settings.displayName);
  const [server, setServer] = useState(settings.serverUrl);
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      // Plain client: no price stream until there is a session.
      const api = new ApiClient({ serverUrl: server.trim(), token: "" });
      const { token } = mode === "login" ? await api.login(email.trim(), password) : await api.register(email.trim(), password, name.trim());
      update({ serverUrl: server.trim(), token, ...(name.trim() ? { displayName: name.trim() } : {}) });
    } catch (err) {
      setError((err as Error).message === "Failed to fetch" ? "Couldn't reach the server." : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-brand">
        <div className="logo">◆</div>
        <h1>Orso</h1>
        <p className="muted">Live charts, an AI analyst that draws on them, measured setups and USD news calls for gold.</p>
      </div>
      <form className="card form" onSubmit={(e) => void submit(e)}>
        <div className="seg">
          <button type="button" className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>Create account</button>
          <button type="button" className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Sign in</button>
        </div>
        {mode === "register" && (
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" />
          </label>
        )}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoCapitalize="off" />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"} />
        </label>
        {showServer ? (
          <label>
            Server URL
            <input value={server} onChange={(e) => setServer(e.target.value)} placeholder="blank = this site" autoCapitalize="off" autoCorrect="off" />
          </label>
        ) : (
          <button type="button" className="link small" onClick={() => setShowServer(true)}>Server settings</button>
        )}
        {error && <p className="neg small" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? "…" : mode === "login" ? "Sign in" : "Create free account"}</button>
      </form>
      <p className="muted small center">Not financial advice. Trading carries risk of loss.</p>
    </div>
  );
}
