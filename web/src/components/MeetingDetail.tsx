import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  FileText,
  ListChecks,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
} from "lucide-react";
import { api } from "../api";
import type { ChatMessage, Meeting, TranscriptSegment } from "../types";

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
  const [chatMsgs, setChatMsgs] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement>(null);

  async function load() {
    try {
      const res = await api.getMeeting(meetingId);
      setMeeting(res.meeting);
      setSegments(res.segments);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load meeting");
    }
  }

  async function loadChat() {
    try {
      setChatMsgs(await api.listMeetingChat(meetingId));
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void load();
    void loadChat();
  }, [meetingId]);

  // Poll live status while active
  useEffect(() => {
    if (
      !meeting ||
      !["joining", "waiting_room", "in_call", "processing"].includes(meeting.status)
    ) {
      return;
    }
    const id = setInterval(() => void load(), 3500);
    return () => clearInterval(id);
  }, [meeting?.status, meetingId]);

  function seekTo(sec: number) {
    if (!audioRef.current) return;
    audioRef.current.currentTime = sec;
    void audioRef.current.play();
  }

  async function handleStopBot() {
    await api.stopBot(meetingId);
    void load();
  }

  async function handleReprocess() {
    await api.reprocessMeeting(meetingId);
    void load();
  }

  async function handleDelete() {
    if (!confirm("Delete this meeting and its recording permanently?")) return;
    await api.deleteMeeting(meetingId);
    onDeleted();
  }

  async function handleRename() {
    if (!meeting) return;
    const next = prompt("Meeting title:", meeting.title);
    if (!next || next.trim() === meeting.title) return;
    const updated = await api.renameMeeting(meetingId, next.trim());
    setMeeting(updated);
  }

  function copyMarkdown() {
    if (!meeting) return;
    const s = meeting.summary;
    const lines: string[] = [`# ${meeting.title}`, ""];
    if (s) {
      lines.push("## Overview", s.overview, "");
      if (s.key_points?.length) {
        lines.push("## Key Points", ...s.key_points.map((p) => `- ${p}`), "");
      }
      if (s.decisions?.length) {
        lines.push("## Decisions", ...s.decisions.map((d) => `- ${d}`), "");
      }
      if (s.action_items?.length) {
        lines.push(
          "## Action Items",
          ...s.action_items.map(
            (a) =>
              `- [ ] **${a.owner || "Unassigned"}**: ${a.task}${a.deadline ? ` *(due: ${a.deadline})*` : ""}`
          ),
          ""
        );
      }
    }
    if (segments.length) {
      lines.push(
        "## Transcript",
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
      const reply = await api.askMeeting(meetingId, q);
      setChatMsgs((prev) => [...prev, reply]);
    } catch (err) {
      setChatMsgs((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          role: "assistant",
          content: `Error: ${err instanceof Error ? err.message : "Failed to ask AI"}`,
          created_at: new Date().toISOString(),
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  if (error) {
    return (
      <div className="p-6">
        <button onClick={onBack} className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-4">
          <ArrowLeft className="w-4 h-4" /> Back to meetings
        </button>
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-rose-300 text-sm">
          {error}
        </div>
      </div>
    );
  }

  if (!meeting) {
    return <div className="p-8 text-sm text-slate-400">Loading meeting...</div>;
  }

  const isLive = ["joining", "waiting_room", "in_call"].includes(meeting.status);
  const filteredSegments = transcriptQuery.trim()
    ? segments.filter(
        (s) =>
          s.text.toLowerCase().includes(transcriptQuery.toLowerCase()) ||
          s.speaker_name.toLowerCase().includes(transcriptQuery.toLowerCase())
      )
    : segments;

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> All Meetings
          </button>
          <div className="flex items-center gap-3 flex-wrap">
            <h1
              onClick={handleRename}
              title="Click to rename"
              className="text-2xl font-bold text-white cursor-pointer hover:text-emerald-300 transition"
            >
              {meeting.title}
            </h1>
            <StatusBadge status={meeting.status} />
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {new Date(meeting.created_at).toLocaleString()}
            {meeting.duration_sec > 0 ? ` • ${formatTime(meeting.duration_sec)}` : ""}
            {meeting.language ? ` • ${meeting.language.toUpperCase()}` : ""}
          </p>
          {meeting.error_message && (
            <p className="mt-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-1.5 inline-block">
              {meeting.error_message}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isLive && (
            <button
              onClick={handleStopBot}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/30 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" /> Stop Bot
            </button>
          )}
          {meeting.has_audio && !isLive && meeting.status !== "processing" && (
            <button
              onClick={handleReprocess}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Reprocess
            </button>
          )}
          <button
            onClick={copyMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <ClipboardCopy className="w-3.5 h-3.5" />
            {copied ? "Copied!" : "Copy Notes"}
          </button>
          <button
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-slate-400 hover:text-rose-400 hover:border-rose-500/40 cursor-pointer"
            title="Delete meeting"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Audio Player */}
      {meeting.has_audio && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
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
      <div className="flex border-b border-slate-800 gap-6">
        <button
          onClick={() => setTab("summary")}
          className={`pb-3 text-sm font-medium inline-flex items-center gap-2 border-b-2 transition cursor-pointer ${
            tab === "summary"
              ? "border-emerald-400 text-emerald-400"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <ListChecks className="w-4 h-4" /> Summary & Actions
        </button>
        <button
          onClick={() => setTab("transcript")}
          className={`pb-3 text-sm font-medium inline-flex items-center gap-2 border-b-2 transition cursor-pointer ${
            tab === "transcript"
              ? "border-emerald-400 text-emerald-400"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <FileText className="w-4 h-4" /> Transcript ({segments.length})
        </button>
        <button
          onClick={() => setTab("chat")}
          className={`pb-3 text-sm font-medium inline-flex items-center gap-2 border-b-2 transition cursor-pointer ${
            tab === "chat"
              ? "border-emerald-400 text-emerald-400"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <MessageSquare className="w-4 h-4" /> Ask AI
        </button>
      </div>

      {/* Tab Content */}
      {tab === "summary" && (
        <div className="space-y-5">
          {!meeting.summary ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
              {meeting.status === "completed"
                ? "No summary generated."
                : "Summary will appear automatically once recording and transcription complete."}
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                <h2 className="text-sm font-semibold text-emerald-400 uppercase tracking-wider mb-2">
                  Overview
                </h2>
                <p className="text-sm leading-relaxed text-slate-200">
                  {meeting.summary.overview}
                </p>
                {meeting.summary.topics?.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-4">
                    {meeting.summary.topics.map((t, i) => (
                      <span
                        key={i}
                        className="rounded-full bg-slate-800 border border-slate-700 px-2.5 py-0.5 text-xs text-slate-300"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid md:grid-cols-2 gap-5">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                  <h2 className="text-sm font-semibold text-slate-200 mb-3">
                    Key Discussion Points
                  </h2>
                  {meeting.summary.key_points?.length ? (
                    <ul className="space-y-2 text-sm text-slate-300 list-disc pl-4">
                      {meeting.summary.key_points.map((pt, i) => (
                        <li key={i}>{pt}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-500">None extracted.</p>
                  )}
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                  <h2 className="text-sm font-semibold text-slate-200 mb-3">
                    Decisions Made
                  </h2>
                  {meeting.summary.decisions?.length ? (
                    <ul className="space-y-2 text-sm text-slate-300">
                      {meeting.summary.decisions.map((d, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{d}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-500">No explicit decisions recorded.</p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                <h2 className="text-sm font-semibold text-slate-200 mb-3">
                  Action Items
                </h2>
                {meeting.summary.action_items?.length ? (
                  <div className="divide-y divide-slate-800">
                    {meeting.summary.action_items.map((item, i) => (
                      <div key={i} className="py-2.5 flex items-start justify-between gap-4">
                        <div className="text-sm text-slate-200">{item.task}</div>
                        <div className="shrink-0 text-right">
                          <span className="inline-block rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-xs font-medium text-emerald-300">
                            {item.owner || "Unassigned"}
                          </span>
                          {item.deadline && (
                            <span className="ml-2 text-xs text-slate-400">
                              {item.deadline}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No action items detected.</p>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "transcript" && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
            <input
              type="text"
              value={transcriptQuery}
              onChange={(e) => setTranscriptQuery(e.target.value)}
              placeholder="Filter transcript by keyword or speaker..."
              className="w-full rounded-xl border border-slate-800 bg-slate-900 pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 divide-y divide-slate-800/80">
            {filteredSegments.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No transcript segments available yet.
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
                      meeting.has_audio ? "cursor-pointer hover:bg-slate-800/50" : ""
                    } ${isActive ? "bg-emerald-500/10 border-l-2 border-l-emerald-400" : ""}`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-semibold text-emerald-400">
                        {seg.speaker_name}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {formatTime(seg.start_sec)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-200 leading-relaxed">{seg.text}</p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === "chat" && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 flex flex-col h-[500px]">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {chatMsgs.length === 0 && (
              <div className="text-sm text-slate-400 text-center py-12">
                Ask anything about this meeting — e.g. <em>"Apa keputusan utama?"</em> or{" "}
                <em>"List action items for Andi"</em>.
              </div>
            )}
            {chatMsgs.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[80%] rounded-xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-emerald-500 text-slate-950 font-medium"
                      : "bg-slate-800 text-slate-100"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}
            {asking && (
              <div className="text-xs text-slate-400 italic">Thinking...</div>
            )}
          </div>

          <form onSubmit={handleAsk} className="p-3 border-t border-slate-800 flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask AI about this meeting..."
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-4 py-2 text-sm font-semibold text-slate-950 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-4 h-4" /> Ask
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function StatusBadge({ status }: { status: Meeting["status"] }) {
  const styles: Record<Meeting["status"], string> = {
    scheduled: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    joining: "bg-amber-500/15 text-amber-300 border-amber-500/30 animate-pulse",
    waiting_room: "bg-amber-500/15 text-amber-300 border-amber-500/30 animate-pulse",
    in_call: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 animate-pulse",
    processing: "bg-violet-500/15 text-violet-300 border-violet-500/30 animate-pulse",
    completed: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  };
  const labels: Record<Meeting["status"], string> = {
    scheduled: "Scheduled",
    joining: "Joining Meet...",
    waiting_room: "In Lobby",
    in_call: "Recording Live",
    processing: "Transcribing & Summarizing",
    completed: "Ready",
    failed: "Failed",
  };
  return (
    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}
