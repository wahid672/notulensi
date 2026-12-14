import { useEffect, useState, type FormEvent } from "react";
import { Send, Sparkles } from "lucide-react";
import { api } from "../api";
import type { ChatMessage, SearchHit } from "../types";
import { formatTime } from "./MeetingDetail";

interface Props {
  onOpenMeeting: (id: string) => void;
}

export function GlobalChat({ onOpenMeeting }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sources, setSources] = useState<SearchHit[]>([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void api.listGlobalChat().then(setMessages).catch(() => {});
  }, []);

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
      const res = await api.askGlobal(q);
      setMessages((prev) => [...prev, res.message]);
      setSources(res.sources || []);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: "assistant",
          content: `Error: ${err instanceof Error ? err.message : "Failed"}`,
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-emerald-400" /> Ask AI (Second Brain)
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Query decisions, tasks, and discussions across all your recorded meetings.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 flex flex-col h-[540px]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 && (
            <div className="text-center text-sm text-slate-400 py-16">
              Try asking: <em>"Apa yang kita putuskan tentang deadline peluncuran?"</em>
            </div>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[82%] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-emerald-500 text-slate-950 font-medium"
                    : "bg-slate-800 text-slate-100"
                }`}
              >
                {m.content}
              </div>
            </div>
          ))}
          {loading && <div className="text-xs text-slate-400 italic">Searching meetings...</div>}
        </div>

        <form onSubmit={handleSubmit} className="p-3 border-t border-slate-800 flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask across all your meetings..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-slate-950 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-4 h-4" /> Ask
          </button>
        </form>
      </div>

      {sources.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Referenced Meeting Excerpts
          </h3>
          <div className="grid md:grid-cols-2 gap-3">
            {sources.slice(0, 4).map((s, i) => (
              <button
                key={i}
                onClick={() => onOpenMeeting(s.meeting_id)}
                className="text-left rounded-xl border border-slate-800 bg-slate-900/60 hover:border-emerald-500/40 p-3 transition cursor-pointer"
              >
                <div className="text-xs font-semibold text-emerald-400 flex justify-between">
                  <span>{s.meeting_title}</span>
                  <span className="font-mono text-slate-500">{formatTime(s.start_sec)}</span>
                </div>
                <p className="text-xs text-slate-300 mt-1 line-clamp-3">{s.content}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
