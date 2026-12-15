import type {
  BotLoginState,
  Capabilities,
  ChatMessage,
  Meeting,
  SearchHit,
  TranscriptSegment,
  User,
} from "./types";

const TOKEN_KEY = "notulensi_token";

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(tok: string): void {
  if (tok) {
    localStorage.setItem(TOKEN_KEY, tok);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const errMsg =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  capabilities: () => request<Capabilities>("/api/system/capabilities"),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, name: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, name, password }),
    }),
  me: () => request<User>("/api/me"),
  updateSettings: (payload: {
    name: string;
    bot_name: string;
    preferred_language: string;
    auto_join_enabled: boolean;
  }) =>
    request<User>("/api/me/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  updateBotSession: (cookiesJson: string) =>
    request<User>("/api/me/bot-session", {
      method: "PUT",
      body: JSON.stringify({ cookies_json: cookiesJson }),
    }),
  startBotLogin: () =>
    request<BotLoginState>("/api/me/bot-login/start", { method: "POST" }),
  getBotLoginState: () =>
    request<BotLoginState>("/api/me/bot-login/state"),
  sendBotLoginInput: (payload: {
    type: "click" | "type" | "key";
    x?: number;
    y?: number;
    text?: string;
    key?: string;
  }) =>
    request<{ ok: boolean }>("/api/me/bot-login/input", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  stopBotLogin: () =>
    request<{ stopped: boolean }>("/api/me/bot-login/stop", { method: "POST" }),
  calendarAuthUrl: () => request<{ url: string }>("/api/calendar/auth-url"),
  calendarSync: () =>
    request<{ synced: number }>("/api/calendar/sync", { method: "POST" }),
  calendarDisconnect: () =>
    request<{ ok: boolean }>("/api/calendar/disconnect", { method: "POST" }),

  listMeetings: (q = "") =>
    request<Meeting[]>(
      `/api/meetings${q ? `?q=${encodeURIComponent(q)}` : ""}`
    ),
  joinMeeting: (payload: {
    title: string;
    meet_url: string;
    language: string;
    bot_name?: string;
  }) =>
    request<Meeting>("/api/meetings/join", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  uploadMeeting: (file: File, title: string, language: string) => {
    const form = new FormData();
    form.append("file", file);
    if (title) form.append("title", title);
    if (language) form.append("language", language);
    return request<Meeting>("/api/meetings/upload", {
      method: "POST",
      body: form,
    });
  },
  getMeeting: (id: string) =>
    request<{ meeting: Meeting; segments: TranscriptSegment[] }>(
      `/api/meetings/${id}`
    ),
  renameMeeting: (id: string, title: string) =>
    request<Meeting>(`/api/meetings/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  stopBot: (id: string) =>
    request<{ stopped: boolean }>(`/api/meetings/${id}/stop`, {
      method: "POST",
    }),
  reprocessMeeting: (id: string) =>
    request<{ status: string }>(`/api/meetings/${id}/reprocess`, {
      method: "POST",
    }),
  deleteMeeting: (id: string) =>
    request<{ deleted: boolean }>(`/api/meetings/${id}`, {
      method: "DELETE",
    }),
  audioUrl: (id: string) =>
    `/api/meetings/${id}/audio?token=${encodeURIComponent(getToken())}`,

  listMeetingChat: (id: string) =>
    request<ChatMessage[]>(`/api/meetings/${id}/chat`),
  askMeeting: (id: string, question: string) =>
    request<ChatMessage>(`/api/meetings/${id}/chat`, {
      method: "POST",
      body: JSON.stringify({ question }),
    }),

  listGlobalChat: () => request<ChatMessage[]>("/api/chat"),
  askGlobal: (question: string) =>
    request<{ message: ChatMessage; sources: SearchHit[] }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ question }),
    }),
  search: (q: string) =>
    request<SearchHit[]>(`/api/search?q=${encodeURIComponent(q)}`),
};
