import type {
  Capabilities,
  CaptchaChallenge,
  ChatMessage,
  ChatSession,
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
  getCaptcha: () => request<CaptchaChallenge>("/api/auth/captcha"),
  login: (payload: {
    email: string;
    password: string;
    captcha_token: string;
    captcha_answer: string;
  }) =>
    request<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  register: (payload: {
    email: string;
    name: string;
    password: string;
    captcha_token: string;
    captcha_answer: string;
  }) =>
    request<{ token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  me: () => request<User>("/api/me"),
  updateSettings: (payload: { name: string; preferred_language: string }) =>
    request<User>("/api/me/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  updateGroqKey: (groqApiKey: string) =>
    request<User>("/api/me/groq-key", {
      method: "PUT",
      body: JSON.stringify({ groq_api_key: groqApiKey }),
    }),
  addGroqKeys: (label: string, groqApiKey: string) =>
    request<User>("/api/me/groq-keys", {
      method: "POST",
      body: JSON.stringify({ label, groq_api_key: groqApiKey }),
    }),
  deleteGroqKey: (keyId: string) =>
    request<User>(`/api/me/groq-keys/${encodeURIComponent(keyId)}`, {
      method: "DELETE",
    }),

  listMeetings: (q = "") =>
    request<Meeting[]>(
      `/api/meetings${q ? `?q=${encodeURIComponent(q)}` : ""}`
    ),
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
  reprocessMeeting: (id: string) =>
    request<{ status: string }>(`/api/meetings/${id}/reprocess`, {
      method: "POST",
    }),
  inferSpeakers: (id: string) =>
    request<TranscriptSegment[]>(`/api/meetings/${id}/infer-speakers`, {
      method: "POST",
    }),
  renameSpeaker: (
    id: string,
    payload: {
      segment_id?: number;
      old_speaker: string;
      new_speaker: string;
      apply_to_all: boolean;
    }
  ) =>
    request<TranscriptSegment[]>(`/api/meetings/${id}/speakers`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteMeeting: (id: string) =>
    request<{ deleted: boolean }>(`/api/meetings/${id}`, {
      method: "DELETE",
    }),
  audioUrl: (id: string) =>
    `/api/meetings/${id}/audio?token=${encodeURIComponent(getToken())}`,

  listMeetingChatSessions: (id: string) =>
    request<ChatSession[]>(`/api/meetings/${id}/chat/sessions`),
  createMeetingChatSession: (id: string) =>
    request<ChatSession>(`/api/meetings/${id}/chat/sessions`, { method: "POST" }),
  deleteMeetingChatSession: (id: string, sessionId: string) =>
    request<{ deleted: boolean }>(`/api/meetings/${id}/chat/sessions/${sessionId}`, {
      method: "DELETE",
    }),
  deleteAllMeetingChatSessions: (id: string) =>
    request<{ deleted: boolean }>(`/api/meetings/${id}/chat/sessions`, {
      method: "DELETE",
    }),
  listMeetingChat: (id: string, sessionId?: string) =>
    request<ChatMessage[]>(
      `/api/meetings/${id}/chat${sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ""}`
    ),
  askMeeting: (id: string, question: string, sessionId?: string) =>
    request<{ session: ChatSession; message: ChatMessage }>(`/api/meetings/${id}/chat`, {
      method: "POST",
      body: JSON.stringify({ question, session_id: sessionId || "" }),
    }),

  listGlobalChatSessions: () => request<ChatSession[]>("/api/chat/sessions"),
  createGlobalChatSession: () =>
    request<ChatSession>("/api/chat/sessions", { method: "POST" }),
  deleteGlobalChatSession: (sessionId: string) =>
    request<{ deleted: boolean }>(`/api/chat/sessions/${sessionId}`, {
      method: "DELETE",
    }),
  deleteAllGlobalChatSessions: () =>
    request<{ deleted: boolean }>("/api/chat/sessions", { method: "DELETE" }),
  listGlobalChat: (sessionId?: string) =>
    request<ChatMessage[]>(
      `/api/chat${sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ""}`
    ),
  askGlobal: (question: string, sessionId?: string) =>
    request<{ session: ChatSession; message: ChatMessage; sources: SearchHit[] }>("/api/chat", {
      method: "POST",
      body: JSON.stringify({ question, session_id: sessionId || "" }),
    }),
  search: (q: string) =>
    request<SearchHit[]>(`/api/search?q=${encodeURIComponent(q)}`),

  // Super Admin
  adminListUsers: () => request<User[]>("/api/admin/users"),
  adminCreateUser: (payload: {
    email: string;
    name: string;
    password: string;
    role: "user" | "superadmin";
  }) =>
    request<User>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  adminUpdateUser: (
    id: string,
    payload: {
      name: string;
      role: "user" | "superadmin";
      is_active: boolean;
      password?: string;
    }
  ) =>
    request<User>(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  adminDeleteUser: (id: string) =>
    request<{ deleted: boolean }>(`/api/admin/users/${id}`, {
      method: "DELETE",
    }),
};
