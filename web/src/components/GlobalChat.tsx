import { useEffect, useState, type FormEvent } from "react";
import { MessageSquarePlus, MessageSquareText, Send, Trash2 } from "lucide-react";
import { api } from "../api";
import type { ChatMessage, ChatSession, SearchHit } from "../types";
import { formatTime } from "./MeetingDetail";

interface Props {
  onOpenMeeting: (id: string) => void;
}

export function GlobalChat({ onOpenMeeting }: Props) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sources, setSources] = useState<SearchHit[]>([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);

  async function initSessions() {
    try {
      const list = await api.listGlobalChatSessions();
      setSessions(list);
      if (list.length > 0) {
        setActiveSessionId(list[0].id);
        setMessages(await api.listGlobalChat(list[0].id));
      } else {
        setActiveSessionId("");
        setMessages([]);
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void initSessions();
  }, []);

  async function selectSession(sid: string) {
    setActiveSessionId(sid);
    setSources([]);
    try {
      setMessages(await api.listGlobalChat(sid));
    } catch {
      setMessages([]);
    }
  }

  async function handleNewConversation() {
    setSources([]);
    try {
      const created = await api.createGlobalChatSession();
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      setMessages([]);
    } catch {
      setActiveSessionId("");
      setMessages([]);
    }
  }

  async function handleDeleteSession(sid: string) {
    if (!confirm("Hapus percakapan ini?")) return;
    await api.deleteGlobalChatSession(sid);
    const remaining = sessions.filter((s) => s.id !== sid);
    setSessions(remaining);
    if (activeSessionId === sid) {
      if (remaining.length > 0) {
        await selectSession(remaining[0].id);
      } else {
        setActiveSessionId("");
        setMessages([]);
        setSources([]);
      }
    }
  }

  async function handleDeleteAll() {
    if (!confirm("Hapus seluruh log percakapan Tanya AI?")) return;
    await api.deleteAllGlobalChatSessions();
    setSessions([]);
    setActiveSessionId("");
    setMessages([]);
    setSources([]);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!question.trim() || loading) return;
    const q = question.trim();
    setQuestion("");
    setMessages((prev) => [
      ...prev,
      { id: Date.now(), role: "user", content: q, created_at: new Date().toISOString() },
    ]);
    setLoading(true);
    try {
      const res = await api.askGlobal(q, activeSessionId || undefined);
      setActiveSessionId(res.session.id);
      setSessions((prev) => {
        const exists = prev.some((s) => s.id === res.session.id);
        if (exists) {
          return [res.session, ...prev.filter((s) => s.id !== res.session.id)];
        }
        return [res.session, ...prev];
      });
      setMessages((prev) => [...prev, res.message]);
      setSources(res.sources || []);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: "assistant",
          content: `Error: ${err instanceof Error ? err.message : "Gagal memproses"}`,
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-950 flex items-center gap-2">
            <MessageSquareText className="w-5 h-5 text-teal-700" /> Tanya AI (Semua Rapat)
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Cari keputusan, tugas, atau detail pembahasan di seluruh riwayat rapat Anda.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void handleNewConversation()}
            className="rounded-xl bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <MessageSquarePlus className="w-4 h-4" /> Percakapan Baru
          </button>
          {sessions.length > 0 && (
            <button
              onClick={() => void handleDeleteAll()}
              className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Hapus Semua Log
            </button>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-4">
        {/* Session History List */}
        <div className="lg:col-span-3 rounded-2xl border border-zinc-200 bg-white p-3 space-y-2 shadow-2xs h-fit max-h-[220px] lg:max-h-[540px] overflow-y-auto">
          <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-2 pt-1">
            Riwayat Percakapan
          </div>
          {sessions.length === 0 ? (
            <p className="text-xs text-zinc-400 px-2 py-3">Belum ada riwayat chat.</p>
          ) : (
            <div className="space-y-1">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition ${
                    activeSessionId === s.id
                      ? "bg-teal-50 text-teal-800 border border-teal-200 font-semibold"
                      : "text-zinc-600 hover:bg-zinc-100"
                  }`}
                >
                  <button
                    onClick={() => void selectSession(s.id)}
                    className="flex-1 text-left truncate cursor-pointer"
                    title={s.title}
                  >
                    {s.title}
                  </button>
                  <button
                    onClick={() => void handleDeleteSession(s.id)}
                    className="p-1 text-zinc-400 hover:text-rose-600 cursor-pointer shrink-0"
                    title="Hapus percakapan ini"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Active Chat Box */}
        <div className="lg:col-span-9 space-y-4">
          <div className="rounded-2xl border border-zinc-200 bg-white flex flex-col h-[460px] sm:h-[540px] shadow-2xs overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#FAF9F6]/50">
              {messages.length === 0 && (
                <div className="text-center text-sm text-zinc-500 py-14 px-4">
                  Coba tanyakan: <em>"Apa yang kita putuskan tentang jadwal rilis?"</em>
                </div>
              )}
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                      m.role === "user"
                        ? "bg-teal-700 text-white font-medium"
                        : "bg-white border border-zinc-200 text-zinc-800"
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {loading && (
                <div className="text-xs text-zinc-500 italic">Mencari di arsip rapat...</div>
              )}
            </div>

            <form onSubmit={handleSubmit} className="p-3 border-t border-zinc-200 bg-white flex gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Tanya lintas semua rapat..."
                className="flex-1 min-w-0 rounded-xl border border-zinc-300 bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !question.trim()}
                className="rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Kirim</span>
              </button>
            </form>
          </div>

          {sources.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                Rujukan Cuplikan Rapat
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                {sources.slice(0, 4).map((s, i) => (
                  <button
                    key={i}
                    onClick={() => onOpenMeeting(s.meeting_id)}
                    className="text-left rounded-xl border border-zinc-200 bg-white hover:border-teal-600 p-3.5 transition cursor-pointer shadow-2xs"
                  >
                    <div className="text-xs font-bold text-teal-700 flex justify-between gap-2">
                      <span className="truncate">{s.meeting_title}</span>
                      <span className="font-mono text-zinc-400 shrink-0">
                        {formatTime(s.start_sec)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600 mt-1 line-clamp-3">{s.content}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
