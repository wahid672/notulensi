import { useEffect, useState, type FormEvent } from "react";
import {
  Bot,
  Calendar,
  Chrome,
  Download,
  LogOut,
  MessageSquare,
  Mic,
  Plus,
  Search,
  Settings,
  Upload,
  Video,
  X,
} from "lucide-react";
import { api, getToken, setToken } from "./api";
import { AuthScreen } from "./components/AuthScreen";
import { GlobalChat } from "./components/GlobalChat";
import { formatTime, MeetingDetail, StatusBadge } from "./components/MeetingDetail";
import { SettingsView } from "./components/SettingsView";
import type { Capabilities, Meeting, User } from "./types";

type NavPage = "meetings" | "chat" | "settings";

export default function App() {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [page, setPage] = useState<NavPage>("meetings");
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showExtensionModal, setShowExtensionModal] = useState(false);

  useEffect(() => {
    void api.capabilities().then(setCaps).catch(() => {});
    if (!getToken()) {
      setAuthChecked(true);
      return;
    }
    api
      .me()
      .then((u) => {
        setUser(u);
        if (window.location.pathname === "/settings") {
          setPage("settings");
        }
      })
      .catch(() => setToken(""))
      .finally(() => setAuthChecked(true));
  }, []);

  async function refreshMeetings(q = searchQuery) {
    if (!user) return;
    try {
      setMeetings(await api.listMeetings(q));
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!user) return;
    void refreshMeetings();
  }, [user, searchQuery]);

  // Auto-refresh while any meeting is active
  useEffect(() => {
    if (!user) return;
    const hasActive = meetings.some((m) =>
      ["joining", "waiting_room", "in_call", "processing"].includes(m.status)
    );
    if (!hasActive) return;
    const id = setInterval(() => void refreshMeetings(), 4000);
    return () => clearInterval(id);
  }, [user, meetings, searchQuery]);

  function handleLogout() {
    setToken("");
    setUser(null);
    setSelectedMeetingId(null);
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-400 text-sm">
        Loading Notulensi...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen caps={caps} onAuthenticated={(u) => setUser(u)} />;
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-950 text-slate-100">
      {/* Sidebar */}
      <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-900/50 p-4 flex flex-col justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-white leading-tight">Notulensi</div>
              <div className="text-[11px] text-slate-400">Go + Groq Whisper</div>
            </div>
          </div>

          <nav className="space-y-1">
            <NavButton
              active={page === "meetings" && !selectedMeetingId}
              icon={<Video className="w-4 h-4" />}
              label="Meetings"
              onClick={() => {
                setPage("meetings");
                setSelectedMeetingId(null);
              }}
            />
            <NavButton
              active={page === "chat"}
              icon={<MessageSquare className="w-4 h-4" />}
              label="Ask AI (All)"
              onClick={() => {
                setPage("chat");
                setSelectedMeetingId(null);
              }}
            />
            <NavButton
              active={page === "settings"}
              icon={<Settings className="w-4 h-4" />}
              label="Settings"
              onClick={() => {
                setPage("settings");
                setSelectedMeetingId(null);
              }}
            />
            <NavButton
              active={false}
              icon={<Chrome className="w-4 h-4" />}
              label="Chrome Extension"
              onClick={() => setShowExtensionModal(true)}
            />
          </nav>

          {caps && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1.5 text-[11px] text-slate-400">
              <div className="flex justify-between">
                <span>Groq STT</span>
                <span className={caps.groq_stt_configured ? "text-emerald-400" : "text-amber-400"}>
                  {caps.groq_stt_configured ? "Ready" : "Missing Key"}
                </span>
              </div>
              <div className="flex justify-between">
                <span>AI Summary</span>
                <span className={caps.llm_configured ? "text-emerald-400" : "text-amber-400"}>
                  {caps.llm_configured ? "Ready" : "Missing Key"}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Meet Bot</span>
                <span className={caps.live_bot_supported ? "text-emerald-400" : "text-slate-500"}>
                  {caps.live_bot_supported ? "Linux Ready" : "Docker Only"}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-slate-800 mt-4 flex items-center justify-between px-2">
          <div className="truncate">
            <div className="text-xs font-medium text-white truncate">{user.name}</div>
            <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
          </div>
          <button
            onClick={handleLogout}
            title="Sign out"
            className="p-2 text-slate-400 hover:text-rose-400 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto">
        {selectedMeetingId ? (
          <MeetingDetail
            meetingId={selectedMeetingId}
            onBack={() => {
              setSelectedMeetingId(null);
              void refreshMeetings();
            }}
            onDeleted={() => {
              setSelectedMeetingId(null);
              void refreshMeetings();
            }}
          />
        ) : page === "chat" ? (
          <GlobalChat onOpenMeeting={(id) => setSelectedMeetingId(id)} />
        ) : page === "settings" ? (
          <SettingsView user={user} caps={caps} onUserUpdated={setUser} />
        ) : (
          <div className="max-w-5xl mx-auto p-6 space-y-6">
            {/* Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-white">Meetings</h1>
                <p className="text-sm text-slate-400">
                  Send a bot to Google Meet or upload an audio recording for instant notes.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {user.google_connected && (
                  <button
                    onClick={() => void api.calendarSync().then(() => refreshMeetings())}
                    className="rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5 text-emerald-400" /> Sync Calendar
                  </button>
                )}
                <button
                  onClick={() => setShowExtensionModal(true)}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Chrome className="w-3.5 h-3.5" /> Chrome Extension
                </button>
                <button
                  onClick={() => setShowUploadModal(true)}
                  className="rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" /> Upload Audio
                </button>
                <button
                  onClick={() => setShowJoinModal(true)}
                  className="rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-semibold text-slate-950 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Join Google Meet
                </button>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search meetings by title or summary..."
                className="w-full rounded-xl border border-slate-800 bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {/* List */}
            {meetings.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/30 p-12 text-center space-y-3">
                <Mic className="w-10 h-10 text-slate-600 mx-auto" />
                <h2 className="text-base font-semibold text-slate-200">No meetings yet</h2>
                <p className="text-sm text-slate-400 max-w-md mx-auto">
                  Paste a Google Meet link to dispatch your AI notetaker bot, or upload an existing
                  audio/video file to test Groq Whisper transcription.
                </p>
              </div>
            ) : (
              <div className="grid gap-3">
                {meetings.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setSelectedMeetingId(m.id)}
                    className="w-full text-left rounded-xl border border-slate-800 bg-slate-900/60 hover:border-emerald-500/40 p-4 transition cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-white">{m.title}</div>
                      <StatusBadge status={m.status} />
                    </div>
                    <div className="text-xs text-slate-400 mt-1 flex flex-wrap gap-3">
                      <span>
                        {m.scheduled_start
                          ? `Scheduled: ${new Date(m.scheduled_start).toLocaleString()}`
                          : new Date(m.created_at).toLocaleString()}
                      </span>
                      {m.duration_sec > 0 && <span>• {formatTime(m.duration_sec)}</span>}
                      <span className="capitalize">• {m.source}</span>
                    </div>
                    {m.summary?.overview && (
                      <p className="text-xs text-slate-300 mt-2 line-clamp-2">
                        {m.summary.overview}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {showJoinModal && (
        <JoinMeetModal
          defaultLang={user.preferred_language}
          onClose={() => setShowJoinModal(false)}
          onCreated={(m) => {
            setShowJoinModal(false);
            setMeetings((prev) => [m, ...prev]);
            setSelectedMeetingId(m.id);
          }}
        />
      )}

      {showUploadModal && (
        <UploadModal
          defaultLang={user.preferred_language}
          onClose={() => setShowUploadModal(false)}
          onCreated={(m) => {
            setShowUploadModal(false);
            setMeetings((prev) => [m, ...prev]);
            setSelectedMeetingId(m.id);
          }}
        />
      )}

      {showExtensionModal && (
        <ExtensionModal onClose={() => setShowExtensionModal(false)} />
      )}
    </div>
  );
}

function NavButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
        active
          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
          : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function ExtensionModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Chrome className="w-5 h-5 text-emerald-400" /> Notulensi Chrome Extension
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          Rekam audio tab Google Meet (atau Zoom Web / MS Teams) langsung dari Chrome laptop Anda,
          lengkap dengan deteksi nama pembicara dan suara mikrofon Anda—tanpa risiko diblokir Google Meet.
        </p>

        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2 text-xs text-slate-300">
          <div className="font-semibold text-white mb-1">Cara Pasang (Sekali Saja):</div>
          <div>1. Klik tombol <strong>Download Extension (.zip)</strong> di bawah lalu <strong>Extract</strong> file ZIP-nya.</div>
          <div>2. Buka tab baru di Chrome dan ketik <code>chrome://extensions</code>.</div>
          <div>3. Aktifkan toggle <strong>Developer mode</strong> di pojok kanan atas.</div>
          <div>4. Klik <strong>Load unpacked</strong> lalu pilih folder <code>notulensi-extension</code> hasil extract.</div>
          <div>5. Buka Google Meet → klik ikon <strong>Notulensi Recorder</strong> → Sign In → klik <strong>Start Recording Tab</strong>.</div>
        </div>

        <a
          href="/api/extension/download"
          download="notulensi-extension.zip"
          className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 text-sm font-semibold text-slate-950 inline-flex items-center justify-center gap-2"
        >
          <Download className="w-4 h-4" /> Download Extension (.zip)
        </a>
      </div>
    </div>
  );
}

function JoinMeetModal({
  defaultLang,
  onClose,
  onCreated,
}: {
  defaultLang: string;
  onClose: () => void;
  onCreated: (m: Meeting) => void;
}) {
  const [title, setTitle] = useState("");
  const [meetUrl, setMeetUrl] = useState("");
  const [language, setLanguage] = useState(defaultLang);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const m = await api.joinMeeting({ title, meet_url: meetUrl, language });
      onCreated(m);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to join meeting");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Send Bot to Google Meet</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Google Meet URL</label>
            <input
              type="url"
              required
              value={meetUrl}
              onChange={(e) => setMeetUrl(e.target.value)}
              placeholder="https://meet.google.com/abc-defg-hij"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Title (optional)</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Weekly Product Sync"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            >
              <option value="">Auto-detect</option>
              <option value="id">Bahasa Indonesia (id)</option>
              <option value="en">English (en)</option>
            </select>
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 text-sm font-semibold text-slate-950 cursor-pointer"
          >
            {loading ? "Dispatching bot..." : "Dispatch Bot"}
          </button>
        </form>
      </div>
    </div>
  );
}

function UploadModal({
  defaultLang,
  onClose,
  onCreated,
}: {
  defaultLang: string;
  onClose: () => void;
  onCreated: (m: Meeting) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState(defaultLang);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError("");
    setLoading(true);
    try {
      const m = await api.uploadMeeting(file, title, language);
      onCreated(m);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Upload Meeting Audio/Video</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              File (MP3, WAV, M4A, OGG, MP4, WebM)
            </label>
            <input
              type="file"
              required
              accept="audio/*,video/*"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Title (optional)</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Client Discovery Call"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            >
              <option value="">Auto-detect</option>
              <option value="id">Bahasa Indonesia (id)</option>
              <option value="en">English (en)</option>
            </select>
          </div>
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <button
            type="submit"
            disabled={loading || !file}
            className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 py-2.5 text-sm font-semibold text-slate-950 cursor-pointer"
          >
            {loading ? "Uploading..." : "Upload & Transcribe"}
          </button>
        </form>
      </div>
    </div>
  );
}
