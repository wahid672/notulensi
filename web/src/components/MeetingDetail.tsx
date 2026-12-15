import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  Edit2,
  FileText,
  ListChecks,
  MessageSquare,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api";
import type { ChatMessage, ChatSession, Meeting, TranscriptSegment } from "../types";

interface Props {
  meetingId: string;
  onBack: () => void;
  onDeleted: () => void;
}

export function formatTime(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function MeetingDetail({ meetingId, onBack, onDeleted }: Props) {
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [tab, setTab] = useState<"summary" | "transcript" | "chat">("summary");
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [currentTime, setCurrentTime] = useState(0);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>("");
  const [chatMsgs, setChatMsgs] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [inferringSpeakers, setInferringSpeakers] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{
    segmentId?: number;
    oldSpeaker: string;
  } | null>(null);
  const [newSpeakerName, setNewSpeakerName] = useState("");
  const [applyToAll, setApplyToAll] = useState(true);
  const [renamingSpeaker, setRenamingSpeaker] = useState(false);
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement>(null);

  async function load() {
    try {
      const res = await api.getMeeting(meetingId);
      setMeeting(res.meeting);
      setSegments(res.segments);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat rapat");
    }
  }

  async function loadChat() {
    try {
      const list = await api.listMeetingChatSessions(meetingId);
      setChatSessions(list);
      if (list.length > 0) {
        setActiveSessionId(list[0].id);
        setChatMsgs(await api.listMeetingChat(meetingId, list[0].id));
      } else {
        setActiveSessionId("");
        setChatMsgs([]);
      }
    } catch {
      // ignore
    }
  }

  async function selectChatSession(sid: string) {
    setActiveSessionId(sid);
    try {
      setChatMsgs(await api.listMeetingChat(meetingId, sid));
    } catch {
      setChatMsgs([]);
    }
  }

  async function handleNewChatSession() {
    try {
      const created = await api.createMeetingChatSession(meetingId);
      setChatSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      setChatMsgs([]);
    } catch {
      setActiveSessionId("");
      setChatMsgs([]);
    }
  }

  async function handleDeleteCurrentChat() {
    if (!activeSessionId) return;
    if (!confirm("Hapus log percakapan ini?")) return;
    await api.deleteMeetingChatSession(meetingId, activeSessionId);
    const remaining = chatSessions.filter((s) => s.id !== activeSessionId);
    setChatSessions(remaining);
    if (remaining.length > 0) {
      await selectChatSession(remaining[0].id);
    } else {
      setActiveSessionId("");
      setChatMsgs([]);
    }
  }

  useEffect(() => {
    void load();
    void loadChat();
  }, [meetingId]);

  useEffect(() => {
    if (!meeting || meeting.status !== "processing") return;
    const id = setInterval(() => void load(), 3500);
    return () => clearInterval(id);
  }, [meeting?.status, meetingId]);

  function seekTo(sec: number) {
    if (!audioRef.current) return;
    audioRef.current.currentTime = sec;
    void audioRef.current.play();
  }

  async function handleReprocess() {
    await api.reprocessMeeting(meetingId);
    void load();
  }

  async function handleInferSpeakers() {
    if (inferringSpeakers) return;
    setInferringSpeakers(true);
    try {
      const updated = await api.inferSpeakers(meetingId);
      setSegments(updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Gagal mendeteksi pembicara");
    } finally {
      setInferringSpeakers(false);
    }
  }

  function openRenameModal(oldSpeaker: string, segmentId?: number, defaultApplyAll = true) {
    setRenameTarget({ segmentId, oldSpeaker });
    setNewSpeakerName(oldSpeaker);
    setApplyToAll(defaultApplyAll);
  }

  async function submitRenameSpeaker(e: FormEvent) {
    e.preventDefault();
    if (!renameTarget || !newSpeakerName.trim() || renamingSpeaker) return;
    setRenamingSpeaker(true);
    try {
      const updated = await api.renameSpeaker(meetingId, {
        segment_id: renameTarget.segmentId,
        old_speaker: renameTarget.oldSpeaker,
        new_speaker: newSpeakerName.trim(),
        apply_to_all: applyToAll,
      });
      setSegments(updated);
      setRenameTarget(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Gagal mengubah nama pembicara");
    } finally {
      setRenamingSpeaker(false);
    }
  }

  async function handleDelete() {
    if (!confirm("Hapus rapat ini beserta rekamannya secara permanen?")) return;
    await api.deleteMeeting(meetingId);
    onDeleted();
  }

  async function handleRename() {
    if (!meeting) return;
    const next = prompt("Judul rapat:", meeting.title);
    if (!next || next.trim() === meeting.title) return;
    const updated = await api.renameMeeting(meetingId, next.trim());
    setMeeting(updated);
  }

  function copyMarkdown() {
    if (!meeting) return;
    const s = meeting.summary;
    const lines: string[] = [`# ${meeting.title}`, ""];
    if (s) {
      lines.push("## Ringkasan", s.overview, "");
      if (s.key_points?.length) {
        lines.push("## Poin Penting", ...s.key_points.map((p) => `- ${p}`), "");
      }
      if (s.decisions?.length) {
        lines.push("## Keputusan", ...s.decisions.map((d) => `- ${d}`), "");
      }
      if (s.action_items?.length) {
        lines.push(
          "## Action Items",
          ...s.action_items.map(
            (a) =>
              `- [ ] **${a.owner || "Unassigned"}**: ${a.task}${a.deadline ? ` *(tenggat: ${a.deadline})*` : ""}`
          ),
          ""
        );
      }
    }
    if (segments.length) {
      lines.push(
        "## Transkrip",
        ...segments.map(
          (seg) => `**[${formatTime(seg.start_sec)}] ${seg.speaker_name}:** ${seg.text}`
        )
      );
    }
    void navigator.clipboard.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    if (!question.trim() || asking) return;
    const q = question.trim();
    setQuestion("");
    setChatMsgs((prev) => [
      ...prev,
      { id: Date.now(), role: "user", content: q, created_at: new Date().toISOString() },
    ]);
    setAsking(true);
    try {
      const res = await api.askMeeting(meetingId, q, activeSessionId || undefined);
      setActiveSessionId(res.session.id);
      setChatSessions((prev) => {
        const exists = prev.some((s) => s.id === res.session.id);
        if (exists) {
          return [res.session, ...prev.filter((s) => s.id !== res.session.id)];
        }
        return [res.session, ...prev];
      });
      setChatMsgs((prev) => [...prev, res.message]);
    } catch (err) {
      setChatMsgs((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: "assistant",
          content: `Error: ${err instanceof Error ? err.message : "Gagal memproses pertanyaan"}`,
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  if (error) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl mx-auto">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-600 hover:text-zinc-950 mb-4 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Kembali ke daftar rapat
        </button>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-700 text-sm">
          {error}
        </div>
      </div>
    );
  }

  if (!meeting) {
    return <div className="p-8 text-sm text-zinc-500">Memuat detail rapat...</div>;
  }

  const filteredSegments = transcriptQuery.trim()
    ? segments.filter(
        (s) =>
          s.text.toLowerCase().includes(transcriptQuery.toLowerCase()) ||
          s.speaker_name.toLowerCase().includes(transcriptQuery.toLowerCase())
      )
    : segments;

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-900 mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Semua Rapat
          </button>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1
              onClick={handleRename}
              title="Klik untuk ubah judul"
              className="text-xl sm:text-2xl font-bold text-zinc-950 cursor-pointer hover:text-teal-700 transition break-words"
            >
              {meeting.title}
            </h1>
            <StatusBadge status={meeting.status} />
          </div>
          <p className="text-xs text-zinc-500 mt-1">
            {new Date(meeting.created_at).toLocaleString("id-ID")}
            {meeting.duration_sec > 0 ? ` • ${formatTime(meeting.duration_sec)}` : ""}
            {meeting.language ? ` • ${meeting.language.toUpperCase()}` : ""}
            {` • ${meeting.source === "extension" ? "Chrome Extension" : "Upload Audio"}`}
          </p>
          {meeting.error_message && (
            <p className="mt-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 inline-block">
              {meeting.error_message}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {meeting.has_audio && meeting.status !== "processing" && (
            <button
              onClick={handleReprocess}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Proses Ulang
            </button>
          )}
          <button
            onClick={copyMarkdown}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
          >
            <ClipboardCopy className="w-3.5 h-3.5" />
            {copied ? "Tersalin!" : "Salin Notes"}
          </button>
          <button
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-500 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 cursor-pointer"
            title="Hapus rapat"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Audio Player */}
      {meeting.has_audio && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs">
          <audio
            ref={audioRef}
            controls
            src={api.audioUrl(meeting.id)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            className="w-full h-10"
          />
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-zinc-200 gap-4 sm:gap-6 overflow-x-auto">
        <button
          onClick={() => setTab("summary")}
          className={`pb-3 text-sm font-semibold inline-flex items-center gap-2 border-b-2 whitespace-nowrap transition cursor-pointer ${
            tab === "summary"
              ? "border-teal-700 text-teal-700"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          <ListChecks className="w-4 h-4" /> Ringkasan & Aksi
        </button>
        <button
          onClick={() => setTab("transcript")}
          className={`pb-3 text-sm font-semibold inline-flex items-center gap-2 border-b-2 whitespace-nowrap transition cursor-pointer ${
            tab === "transcript"
              ? "border-teal-700 text-teal-700"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          <FileText className="w-4 h-4" /> Transkrip ({segments.length})
        </button>
        <button
          onClick={() => setTab("chat")}
          className={`pb-3 text-sm font-semibold inline-flex items-center gap-2 border-b-2 whitespace-nowrap transition cursor-pointer ${
            tab === "chat"
              ? "border-teal-700 text-teal-700"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          <MessageSquare className="w-4 h-4" /> Tanya AI
        </button>
      </div>

      {/* Tab Content */}
      {tab === "summary" && (
        <div className="space-y-5">
          {!meeting.summary ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-sm text-zinc-500">
              {meeting.status === "completed"
                ? "Ringkasan tidak tersedia."
                : "Ringkasan akan tampil otomatis setelah proses transkrip selesai."}
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs">
                <h2 className="text-xs font-bold text-teal-700 uppercase tracking-wider mb-2">
                  Ringkasan Eksekutif
                </h2>
                <p className="text-sm leading-relaxed text-zinc-800">
                  {meeting.summary.overview}
                </p>
                {meeting.summary.topics?.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-4">
                    {meeting.summary.topics.map((t, i) => (
                      <span
                        key={i}
                        className="rounded-full bg-[#FAF9F6] border border-zinc-200 px-2.5 py-0.5 text-xs font-medium text-zinc-600"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid md:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs">
                  <h2 className="text-sm font-bold text-zinc-900 mb-3">
                    Poin Pembahasan Utama
                  </h2>
                  {meeting.summary.key_points?.length ? (
                    <ul className="space-y-2 text-sm text-zinc-700 list-disc pl-4">
                      {meeting.summary.key_points.map((pt, i) => (
                        <li key={i}>{pt}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-400">Tidak ada poin terekstrak.</p>
                  )}
                </div>

                <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs">
                  <h2 className="text-sm font-bold text-zinc-900 mb-3">
                    Keputusan Rapat
                  </h2>
                  {meeting.summary.decisions?.length ? (
                    <ul className="space-y-2.5 text-sm text-zinc-700">
                      {meeting.summary.decisions.map((d, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                          <span>{d}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-400">Belum ada keputusan eksplisit.</p>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs">
                <h2 className="text-sm font-bold text-zinc-900 mb-3">
                  Action Items
                </h2>
                {meeting.summary.action_items?.length ? (
                  <div className="divide-y divide-zinc-100">
                    {meeting.summary.action_items.map((item, i) => (
                      <div
                        key={i}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="text-sm text-zinc-800">{item.task}</div>
                        <div className="shrink-0 flex items-center gap-2">
                          <span className="inline-block rounded-md bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                            {item.owner || "Unassigned"}
                          </span>
                          {item.deadline && (
                            <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md font-medium">
                              {item.deadline}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-400">Tidak ada action items terdeteksi.</p>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "transcript" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={transcriptQuery}
                onChange={(e) => setTranscriptQuery(e.target.value)}
                placeholder="Cari kata kunci atau nama pembicara..."
                className="w-full rounded-xl border border-zinc-200 bg-white pl-10 pr-4 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            {segments.length > 0 && (
              <button
                type="button"
                disabled={inferringSpeakers}
                onClick={() => void handleInferSpeakers()}
                className="rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100/70 disabled:opacity-50 px-3.5 py-2.5 text-xs font-semibold text-teal-800 inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {inferringSpeakers ? "Mendeteksi Pembicara..." : "Deteksi Pembicara (AI)"}
              </button>
            )}
          </div>

          {segments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-zinc-500 font-medium mr-1">Pembicara (klik untuk ubah):</span>
              {Object.entries(
                segments.reduce<Record<string, number>>((acc, s) => {
                  acc[s.speaker_name] = (acc[s.speaker_name] || 0) + 1;
                  return acc;
                }, {})
              ).map(([sp, count]) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => openRenameModal(sp, undefined, true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white hover:border-teal-600 px-2.5 py-1 text-xs font-semibold text-zinc-700 cursor-pointer transition"
                  title="Klik untuk ganti nama pembicara ini"
                >
                  <span className="text-teal-700">{sp}</span>
                  <span className="text-[10px] text-zinc-400">({count})</span>
                  <Edit2 className="w-3 h-3 text-zinc-400" />
                </button>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100 shadow-2xs overflow-hidden">
            {filteredSegments.length === 0 ? (
              <div className="p-6 text-sm text-zinc-500">
                Belum ada segmen transkrip.
              </div>
            ) : (
              filteredSegments.map((seg) => {
                const isActive =
                  meeting.has_audio &&
                  currentTime >= seg.start_sec &&
                  currentTime <= seg.end_sec + 0.3;
                return (
                  <div
                    key={seg.id}
                    onClick={() => meeting.has_audio && seekTo(seg.start_sec)}
                    className={`p-4 transition ${
                      meeting.has_audio ? "cursor-pointer hover:bg-zinc-50" : ""
                    } ${isActive ? "bg-teal-50/70 border-l-4 border-l-teal-700" : ""}`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openRenameModal(seg.speaker_name, seg.id, true);
                        }}
                        title="Ubah nama pembicara"
                        className="group inline-flex items-center gap-1 text-xs font-bold text-teal-700 hover:text-teal-900 cursor-pointer"
                      >
                        <span>{seg.speaker_name}</span>
                        <Edit2 className="w-3 h-3 opacity-0 group-hover:opacity-100 transition text-zinc-400" />
                      </button>
                      <span className="text-[11px] font-mono text-zinc-400">
                        {formatTime(seg.start_sec)}
                      </span>
                    </div>
                    <p className="text-sm text-zinc-800 leading-relaxed">{seg.text}</p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === "chat" && (
        <div className="rounded-2xl border border-zinc-200 bg-white flex flex-col h-[480px] sm:h-[540px] shadow-2xs overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-zinc-200 bg-zinc-50/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {chatSessions.length > 0 ? (
                <select
                  value={activeSessionId}
                  onChange={(e) => void selectChatSession(e.target.value)}
                  className="max-w-xs w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:border-teal-600 focus:outline-none"
                >
                  {chatSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs font-medium text-zinc-500">Percakapan Baru</span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleNewChatSession()}
                className="rounded-lg bg-teal-700 hover:bg-teal-800 px-2.5 py-1.5 text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" /> Baru
              </button>
              {activeSessionId && (
                <button
                  type="button"
                  onClick={() => void handleDeleteCurrentChat()}
                  className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 text-xs font-semibold text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                  title="Hapus percakapan ini"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Hapus Log
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FAF9F6]/50">
            {chatMsgs.length === 0 && (
              <div className="text-sm text-zinc-500 text-center py-12 px-4">
                Tanyakan apa saja tentang rapat ini — misal{" "}
                <em>"Apa keputusan utama?"</em> atau{" "}
                <em>"Daftar tugas untuk Budi"</em>.
              </div>
            )}
            {chatMsgs.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${
                    m.role === "user"
                      ? "bg-teal-700 text-white font-medium"
                      : "bg-white border border-zinc-200 text-zinc-800"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}
            {asking && (
              <div className="text-xs text-zinc-500 italic">Sedang menganalisis transkrip...</div>
            )}
          </div>

          <form onSubmit={handleAsk} className="p-3 border-t border-zinc-200 bg-white flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Tanya AI tentang rapat ini..."
              className="flex-1 min-w-0 rounded-xl border border-zinc-300 bg-[#FAF9F6] px-3.5 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 px-4 py-2 text-sm font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Kirim</span>
            </button>
          </form>
        </div>
      )}

      {renameTarget && (
        <div className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-zinc-950">Ubah Nama Pembicara</h2>
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="text-zinc-400 hover:text-zinc-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={submitRenameSpeaker} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Nama Pembicara Baru
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newSpeakerName}
                  onChange={(e) => setNewSpeakerName(e.target.value)}
                  placeholder="Misal: Budi Santoso"
                  className="w-full rounded-xl border border-zinc-300 px-3.5 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              {renameTarget.segmentId !== undefined && (
                <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyToAll}
                    onChange={(e) => setApplyToAll(e.target.checked)}
                    className="rounded border-zinc-300 accent-teal-700"
                  />
                  <span>
                    Terapkan ke semua baris <strong>"{renameTarget.oldSpeaker}"</strong> di rapat ini
                  </span>
                </label>
              )}

              <button
                type="submit"
                disabled={renamingSpeaker || !newSpeakerName.trim()}
                className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                {renamingSpeaker ? "Menyimpan..." : "Simpan Nama Pembicara"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function StatusBadge({ status }: { status: Meeting["status"] }) {
  const styles: Record<Meeting["status"], string> = {
    processing: "bg-amber-50 text-amber-800 border-amber-200 animate-pulse",
    completed: "bg-teal-50 text-teal-800 border-teal-200",
    failed: "bg-rose-50 text-rose-700 border-rose-200",
  };
  const labels: Record<Meeting["status"], string> = {
    processing: "Memproses Audio...",
    completed: "Selesai",
    failed: "Gagal",
  };
  return (
    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}
