import { useEffect, useState, type FormEvent } from "react";
import {
  Chrome,
  Download,
  KeyRound,
  LogOut,
  Menu,
  MessageSquareText,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Upload,
  Users,
  Video,
  X,
} from "lucide-react";
import { api, getToken, setToken } from "./api";
import { AdminUsersView } from "./components/AdminUsersView";
import { AuthScreen } from "./components/AuthScreen";
import { BrandLogo } from "./components/BrandLogo";
import { GlobalChat } from "./components/GlobalChat";
import { LandingPage } from "./components/LandingPage";
import { formatTime, MeetingDetail, StatusBadge } from "./components/MeetingDetail";
import { SettingsView } from "./components/SettingsView";
import type { Capabilities, Meeting, User } from "./types";

type NavPage = "meetings" | "chat" | "settings" | "admin";

export default function App() {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [path, setPath] = useState(() => window.location.pathname);
  const [authMode, setAuthMode] = useState<"login" | "register">(() =>
    window.location.search.includes("mode=register") ? "register" : "login"
  );

  const [page, setPage] = useState<NavPage>("meetings");
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showExtensionModal, setShowExtensionModal] = useState(false);

  function navigate(nextPath: string, mode?: "login" | "register") {
    if (mode) setAuthMode(mode);
    const url = mode === "register" ? `${nextPath}?mode=register` : nextPath;
    window.history.pushState({}, "", url);
    setPath(nextPath);
  }

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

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
        if (window.location.pathname === "/login") {
          window.history.replaceState({}, "", "/");
          setPath("/");
        } else if (window.location.pathname === "/settings") {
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

  useEffect(() => {
    if (!user) return;
    const hasProcessing = meetings.some((m) => m.status === "processing");
    if (!hasProcessing) return;
    const id = setInterval(() => void refreshMeetings(), 4000);
    return () => clearInterval(id);
  }, [user, meetings, searchQuery]);

  function handleLogout() {
    setToken("");
    setUser(null);
    setSelectedMeetingId(null);
    setMobileMenuOpen(false);
    navigate("/");
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] text-zinc-500 text-sm">
        Memuat Notulensi...
      </div>
    );
  }

  if (!user) {
    if (path === "/login") {
      return (
        <AuthScreen
          caps={caps}
          initialMode={authMode}
          onBackHome={() => navigate("/")}
          onAuthenticated={(u) => {
            setUser(u);
            navigate("/");
          }}
        />
      );
    }
    return (
      <LandingPage
        allowSignup={caps?.allow_signup ?? true}
        onNavigateLogin={(mode) => navigate("/login", mode)}
      />
    );
  }

  const groqReady = user.groq_key_set || Boolean(caps?.server_groq_fallback);

  const sidebarContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full justify-between p-3.5">
      <div className="space-y-5">
        <div className="flex items-center justify-between px-1.5 h-10">
          {(!sidebarCollapsed || isMobile) && (
            <BrandLogo size={32} subtitle="Workspace Rapat" />
          )}
          {!isMobile ? (
            <button
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 cursor-pointer"
              title={sidebarCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          ) : (
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <nav className="space-y-1">
          <NavButton
            active={page === "meetings" && !selectedMeetingId}
            collapsed={!isMobile && sidebarCollapsed}
            icon={<Video className="w-4 h-4 shrink-0" />}
            label="Rapat Saya"
            onClick={() => {
              setPage("meetings");
              setSelectedMeetingId(null);
              setMobileMenuOpen(false);
            }}
          />
          <NavButton
            active={page === "chat"}
            collapsed={!isMobile && sidebarCollapsed}
            icon={<MessageSquareText className="w-4 h-4 shrink-0" />}
            label="Tanya AI"
            onClick={() => {
              setPage("chat");
              setSelectedMeetingId(null);
              setMobileMenuOpen(false);
            }}
          />
          <NavButton
            active={page === "settings"}
            collapsed={!isMobile && sidebarCollapsed}
            icon={<Settings className="w-4 h-4 shrink-0" />}
            label="Pengaturan"
            onClick={() => {
              setPage("settings");
              setSelectedMeetingId(null);
              setMobileMenuOpen(false);
            }}
          />
          {user.role === "superadmin" && (
            <NavButton
              active={page === "admin"}
              collapsed={!isMobile && sidebarCollapsed}
              icon={<Users className="w-4 h-4 shrink-0" />}
              label="Kelola User"
              onClick={() => {
                setPage("admin");
                setSelectedMeetingId(null);
                setMobileMenuOpen(false);
              }}
            />
          )}
        </nav>

        {(!sidebarCollapsed || isMobile) && (
          <div className="space-y-2.5">
            <button
              onClick={() => {
                setShowExtensionModal(true);
                setMobileMenuOpen(false);
              }}
              className="w-full rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-50 p-3 text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-teal-800">
                <Chrome className="w-4 h-4 shrink-0" />
                <span>Chrome Extension</span>
              </div>
              <p className="text-[11px] text-teal-700/80 mt-1 leading-snug">
                Rekam Google Meet langsung tanpa bot masuk room.
              </p>
            </button>

            <button
              onClick={() => {
                setPage("settings");
                setSelectedMeetingId(null);
                setMobileMenuOpen(false);
              }}
              className="w-full rounded-xl border border-zinc-200 bg-[#FAF9F6] hover:bg-zinc-100/80 px-3 py-2.5 flex items-center justify-between text-[11px] cursor-pointer"
            >
              <span className="text-zinc-600 font-medium inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-zinc-400" /> Groq API Key
              </span>
              <span className={groqReady ? "text-teal-700 font-bold" : "text-rose-600 font-bold"}>
                {user.groq_key_set ? "Aktif" : caps?.server_groq_fallback ? "Server" : "Belum Diisi"}
              </span>
            </button>
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-zinc-200 mt-4 flex items-center justify-between gap-2 px-1">
        {(!sidebarCollapsed || isMobile) && (
          <div className="min-w-0">
            <div className="text-xs font-bold text-zinc-900 truncate">{user.name}</div>
            <div className="text-[11px] text-zinc-500 truncate">{user.email}</div>
          </div>
        )}
        <button
          onClick={handleLogout}
          title="Keluar"
          className="p-2 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0 mx-auto md:mx-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#FAF9F6] text-zinc-900">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 h-14 border-b border-zinc-200 bg-white/95 backdrop-blur-md px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="p-1.5 -ml-1.5 rounded-lg text-zinc-700 hover:bg-zinc-100 cursor-pointer"
            aria-label="Buka menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <BrandLogo size={28} />
        </div>

        <button
          onClick={() => setShowExtensionModal(true)}
          className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Chrome className="w-3.5 h-3.5" /> Ekstensi
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-zinc-200 shadow-xl z-10">
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-zinc-200 bg-white transition-all duration-200 sticky top-0 h-screen ${
          sidebarCollapsed ? "w-[72px]" : "w-64"
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 overflow-y-auto">
        {!groqReady && page !== "settings" && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <span>
              <strong>Groq API Key belum diisi.</strong> Masukkan Groq API Key pribadi Anda agar
              transkrip dan ringkasan AI dapat berjalan.
            </span>
            <button
              onClick={() => {
                setPage("settings");
                setSelectedMeetingId(null);
              }}
              className="rounded-lg bg-amber-700 hover:bg-amber-800 px-3 py-1 font-semibold text-white cursor-pointer"
            >
              Isi di Pengaturan
            </button>
          </div>
        )}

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
        ) : page === "admin" && user.role === "superadmin" ? (
          <AdminUsersView currentUser={user} />
        ) : (
          <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
            {/* Top Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-zinc-950">Rapat Saya</h1>
                <p className="text-sm text-zinc-500 mt-0.5">
                  Rekam rapat Google Meet lewat Chrome Extension atau upload file audio.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setShowExtensionModal(true)}
                  className="rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100/70 px-3.5 py-2 text-xs font-semibold text-teal-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download Ekstensi
                </button>
                <button
                  onClick={() => setShowUploadModal(true)}
                  className="rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" /> Upload Audio
                </button>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari rapat berdasarkan judul atau isi ringkasan..."
                className="w-full rounded-xl border border-zinc-200 bg-white pl-10 pr-4 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:outline-none shadow-2xs"
              />
            </div>

            {/* List */}
            {meetings.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/70 p-10 sm:p-12 text-center space-y-3">
                <div className="h-12 w-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center mx-auto text-teal-700">
                  <Mic className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-zinc-900">Belum ada catatan rapat</h2>
                <p className="text-sm text-zinc-500 max-w-md mx-auto">
                  Pasang Chrome Extension untuk merekam Google Meet secara langsung, atau upload
                  rekaman audio/video Anda di sini.
                </p>
                <div className="pt-2 flex flex-wrap justify-center gap-2">
                  <button
                    onClick={() => setShowExtensionModal(true)}
                    className="rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Chrome className="w-3.5 h-3.5 text-teal-700" /> Pasang Ekstensi
                  </button>
                  <button
                    onClick={() => setShowUploadModal(true)}
                    className="rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Upload Audio
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-3">
                {meetings.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setSelectedMeetingId(m.id)}
                    className="w-full text-left rounded-2xl border border-zinc-200 bg-white hover:border-teal-600/60 p-4 sm:p-5 transition cursor-pointer shadow-2xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-zinc-950 text-sm sm:text-base">{m.title}</div>
                      <StatusBadge status={m.status} />
                    </div>
                    <div className="text-xs text-zinc-500 mt-1 flex flex-wrap gap-x-3 gap-y-1">
                      <span>{new Date(m.created_at).toLocaleString("id-ID")}</span>
                      {m.duration_sec > 0 && <span>• {formatTime(m.duration_sec)}</span>}
                      <span>
                        • {m.source === "extension" ? "Chrome Extension" : "Upload Audio"}
                      </span>
                    </div>
                    {m.summary?.overview && (
                      <p className="text-xs sm:text-sm text-zinc-600 mt-2.5 line-clamp-2 leading-relaxed">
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
  collapsed,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  collapsed: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={collapsed ? label : undefined}
      className={`w-full flex items-center ${
        collapsed ? "justify-center px-2" : "gap-2.5 px-3"
      } py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer ${
        active
          ? "bg-teal-50 text-teal-800 border border-teal-200"
          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
      }`}
    >
      {icon}
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
}

function ExtensionModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-950 flex items-center gap-2">
            <Chrome className="w-5 h-5 text-teal-700" /> Notulensi Chrome Extension
          </h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-800 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
          Rekam audio tab Google Meet (atau Zoom Web / MS Teams) langsung dari Chrome laptop Anda,
          lengkap dengan deteksi nama pembicara dan suara mikrofon Anda—tanpa bot masuk ke room.
        </p>

        <div className="rounded-xl border border-zinc-200 bg-[#FAF9F6] p-4 space-y-2 text-xs text-zinc-700">
          <div className="font-bold text-zinc-900 mb-1">Cara Pasang (Sekali Saja):</div>
          <div>
            1. Klik <strong>Download Extension (.zip)</strong> di bawah lalu <strong>Extract</strong> file ZIP-nya.
          </div>
          <div>
            2. Buka tab baru di Chrome dan ketik <code>chrome://extensions</code>.
          </div>
          <div>
            3. Aktifkan <strong>Developer mode</strong> di pojok kanan atas.
          </div>
          <div>
            4. Klik <strong>Load unpacked</strong> lalu pilih folder <code>notulensi-extension</code> hasil extract.
          </div>
          <div>
            5. Buka Google Meet → klik ikon <strong>Notulensi Recorder</strong> → Sign In →{" "}
            <strong>Start Recording Tab</strong>.
          </div>
        </div>

        <a
          href="/api/extension/download"
          download="notulensi-extension.zip"
          className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 py-2.5 text-sm font-semibold text-white inline-flex items-center justify-center gap-2 shadow-xs"
        >
          <Download className="w-4 h-4" /> Download Extension (.zip)
        </a>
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
      setError(err instanceof Error ? err.message : "Upload gagal");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-950">Upload Audio / Video Rapat</h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-800 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-1">
              File (MP3, WAV, M4A, OGG, MP4, WebM)
            </label>
            <input
              type="file"
              required
              accept="audio/*,video/*"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-zinc-600 file:mr-3 file:rounded-lg file:border file:border-zinc-200 file:bg-[#FAF9F6] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-zinc-800 hover:file:bg-zinc-100"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-1">
              Judul (opsional)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Rapat Klien Mingguan"
              className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-1">Bahasa</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
            >
              <option value="">Deteksi Otomatis</option>
              <option value="id">Bahasa Indonesia (id)</option>
              <option value="en">English (en)</option>
            </select>
          </div>
          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
          <button
            type="submit"
            disabled={loading || !file}
            className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            {loading ? "Mengunggah..." : "Upload & Transkrip"}
          </button>
        </form>
      </div>
    </div>
  );
}
