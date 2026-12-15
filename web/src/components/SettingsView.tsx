import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { Calendar, Check, KeyRound, LogIn, RefreshCw, Trash2, Unlink, X } from "lucide-react";
import { api } from "../api";
import type { BotLoginState, Capabilities, User } from "../types";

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
  const [cookiesText, setCookiesText] = useState("");
  const [showManualCookies, setShowManualCookies] = useState(false);
  const [savingSession, setSavingSession] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginState, setLoginState] = useState<BotLoginState | null>(null);
  const [typeInput, setTypeInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!loginModalOpen) return;
    let active = true;
    const poll = async () => {
      try {
        const st = await api.getBotLoginState();
        if (!active) return;
        setLoginState(st);
        if (st.status === "success") {
          const fresh = await api.me();
          if (!active) return;
          onUserUpdated(fresh);
          setLoginModalOpen(false);
          setMsg("Akun Google Bot berhasil login & tersimpan!");
        }
      } catch {
        // ignore transient poll errors
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 400);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [loginModalOpen]);

  async function openInteractiveLogin() {
    setMsg("");
    try {
      const st = await api.startBotLogin();
      setLoginState(st);
      setLoginModalOpen(true);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to start interactive login");
    }
  }

  async function closeInteractiveLogin() {
    setLoginModalOpen(false);
    await api.stopBotLogin().catch(() => {});
  }

  async function handleBrowserClick(e: MouseEvent<HTMLImageElement>) {
    const img = imgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1024);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 680);
    await api.sendBotLoginInput({ type: "click", x, y }).catch(() => {});
  }

  async function handleScreenKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Enter" || e.key === "Backspace" || e.key === "Tab" || e.key === "Escape" || e.key.startsWith("Arrow")) {
      e.preventDefault();
      await api.sendBotLoginInput({ type: "key", key: e.key }).catch(() => {});
      return;
    }
    if (e.key.length === 1) {
      e.preventDefault();
      await api.sendBotLoginInput({ type: "type", text: e.key }).catch(() => {});
    }
  }

  async function sendTypedText(e: FormEvent) {
    e.preventDefault();
    if (!typeInput) return;
    const txt = typeInput;
    setTypeInput("");
    await api.sendBotLoginInput({ type: "type", text: txt }).catch(() => {});
  }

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

  async function saveBotSession(e: FormEvent) {
    e.preventDefault();
    setSavingSession(true);
    setMsg("");
    try {
      const updated = await api.updateBotSession(cookiesText);
      onUserUpdated(updated);
      setCookiesText("");
      setMsg("Bot Google session saved.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Invalid cookies JSON");
    } finally {
      setSavingSession(false);
    }
  }

  async function clearBotSession() {
    const updated = await api.updateBotSession("");
    onUserUpdated(updated);
    setMsg("Bot Google session cleared (using guest mode).");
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

      {/* Bot Google Session */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400" /> Akun Google Bot (Google Meet)
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Login sekali dengan akun Google khusus bot agar Google Meet tidak memblokir bot sebagai tamu anonim.
            </p>
          </div>
          {user.bot_session_saved && (
            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs text-emerald-300 shrink-0">
              Connected
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openInteractiveLogin}
            className="rounded-lg bg-white text-slate-950 hover:bg-slate-200 px-4 py-2 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            {user.bot_session_saved ? "Re-login Akun Google Bot" : "Login Akun Google Bot"}
          </button>

          {user.bot_session_saved && (
            <button
              type="button"
              onClick={clearBotSession}
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Hapus Sesi
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowManualCookies((v) => !v)}
            className="text-xs text-slate-400 hover:text-slate-200 ml-auto cursor-pointer underline"
          >
            {showManualCookies ? "Sembunyikan input JSON" : "Atau paste cookies JSON manual"}
          </button>
        </div>

        {showManualCookies && (
          <form onSubmit={saveBotSession} className="space-y-3 pt-2 border-t border-slate-800">
            <textarea
              rows={4}
              value={cookiesText}
              onChange={(e) => setCookiesText(e.target.value)}
              placeholder='Paste cookies JSON array [...] or Playwright storageState {"cookies":[...]}'
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingSession || !cookiesText.trim()}
              className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
            >
              {savingSession ? "Saving..." : "Save Cookies JSON"}
            </button>
          </form>
        )}
      </div>

      {loginModalOpen && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-slate-900 overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white">
                  Login Akun Google Bot
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {loginState?.url || "Membuka browser login Google..."}
                </div>
              </div>
              <button
                type="button"
                onClick={closeInteractiveLogin}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {loginState?.status === "error" && (
                <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
                  {loginState.error || "Login error"}
                </div>
              )}

              <div
                tabIndex={0}
                onKeyDown={handleScreenKeyDown}
                className="rounded-xl border border-slate-700 bg-black overflow-hidden focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {loginState?.image_b64 ? (
                  <img
                    ref={imgRef}
                    src={`data:image/jpeg;base64,${loginState.image_b64}`}
                    alt="Google Login Browser"
                    onClick={handleBrowserClick}
                    className="w-full h-auto block cursor-pointer select-none"
                  />
                ) : (
                  <div className="h-80 flex items-center justify-center text-sm text-slate-400">
                    Memuat layar login Google...
                  </div>
                )}
              </div>

              <form onSubmit={sendTypedText} className="flex flex-wrap gap-2 items-center">
                <input
                  type="text"
                  value={typeInput}
                  onChange={(e) => setTypeInput(e.target.value)}
                  placeholder="Klik kolom di layar atas lalu ketik langsung, atau paste email/password di sini..."
                  className="flex-1 min-w-[240px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Kirim Teks
                </button>
                <button
                  type="button"
                  onClick={() => void api.sendBotLoginInput({ type: "key", key: "Enter" })}
                  className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs text-white cursor-pointer"
                >
                  Enter
                </button>
                <button
                  type="button"
                  onClick={() => void api.sendBotLoginInput({ type: "key", key: "Backspace" })}
                  className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs text-white cursor-pointer"
                >
                  Backspace
                </button>
              </form>
              <p className="text-[11px] text-slate-400">
                Setelah login berhasil dan halaman masuk ke <code>meet.google.com</code>, jendela ini akan tertutup otomatis dan sesi tersimpan.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
