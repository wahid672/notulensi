import { useState, type FormEvent } from "react";
import { Calendar, Check, RefreshCw, Unlink } from "lucide-react";
import { api } from "../api";
import type { Capabilities, User } from "../types";

interface Props {
  user: User;
  caps: Capabilities | null;
  onUserUpdated: (user: User) => void;
}

export function SettingsView({ user, caps, onUserUpdated }: Props) {
  const [name, setName] = useState(user.name);
  const [botName, setBotName] = useState(user.bot_name);
  const [lang, setLang] = useState(user.preferred_language);
  const [autoJoin, setAutoJoin] = useState(user.auto_join_enabled);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      const updated = await api.updateSettings({
        name,
        bot_name: botName,
        preferred_language: lang,
        auto_join_enabled: autoJoin,
      });
      onUserUpdated(updated);
      setMsg("Settings saved.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function connectGoogle() {
    try {
      const { url } = await api.calendarAuthUrl();
      window.location.href = url;
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to start Google OAuth");
    }
  }

  async function syncNow() {
    setMsg("");
    try {
      const res = await api.calendarSync();
      setMsg(`Synced ${res.synced} upcoming Google Meet events.`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Sync failed");
    }
  }

  async function disconnectGoogle() {
    await api.calendarDisconnect();
    onUserUpdated({ ...user, google_connected: false });
    setMsg("Google Calendar disconnected.");
  }

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Settings</h1>
        <p className="text-sm text-slate-400 mt-1">
          Configure your Notulensi bot identity, transcription language, and calendar sync.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4"
      >
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Display Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Google Meet Bot Name
          </label>
          <input
            type="text"
            value={botName}
            onChange={(e) => setBotName(e.target.value)}
            placeholder="Notulensi Bot"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Default Transcription Language
          </label>
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
          >
            <option value="">Auto-detect (Recommended)</option>
            <option value="id">Bahasa Indonesia (id)</option>
            <option value="en">English (en)</option>
          </select>
        </div>

        <label className="flex items-center gap-3 pt-1 cursor-pointer">
          <input
            type="checkbox"
            checked={autoJoin}
            onChange={(e) => setAutoJoin(e.target.checked)}
            className="h-4 w-4 rounded border-slate-600 accent-emerald-500"
          />
          <span className="text-sm text-slate-200">
            Automatically join scheduled Google Calendar meetings
          </span>
        </label>

        <div className="pt-2 flex items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-sm font-semibold text-slate-950 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            {saving ? "Saving..." : "Save Settings"}
          </button>
          {msg && <span className="text-xs text-emerald-300">{msg}</span>}
        </div>
      </form>

      {/* Google Calendar Integration */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-400" /> Google Calendar Auto-Join
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Connect your Google Calendar so Notulensi automatically joins scheduled Meet links.
            </p>
          </div>
          {user.google_connected && (
            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs text-emerald-300">
              Connected
            </span>
          )}
        </div>

        {!caps?.google_oauth_configured ? (
          <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
            Set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in your{" "}
            <code>.env</code> to enable Google Calendar OAuth.
          </p>
        ) : user.google_connected ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={syncNow}
              className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sync Calendar Now
            </button>
            <button
              onClick={disconnectGoogle}
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3.5 py-2 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Unlink className="w-3.5 h-3.5" /> Disconnect
            </button>
          </div>
        ) : (
          <button
            onClick={connectGoogle}
            className="rounded-lg bg-white text-slate-950 hover:bg-slate-200 px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Calendar className="w-4 h-4" /> Connect Google Calendar
          </button>
        )}
      </div>
    </div>
  );
}
