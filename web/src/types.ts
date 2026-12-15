export interface User {
  id: string;
  email: string;
  name: string;
  bot_name: string;
  auto_join_enabled: boolean;
  preferred_language: string;
  google_connected: boolean;
  bot_session_saved: boolean;
}

export interface Capabilities {
  groq_stt_configured: boolean;
  llm_configured: boolean;
  google_oauth_configured: boolean;
  embedding_configured: boolean;
  live_bot_supported: boolean;
  max_concurrent_bots: number;
  allow_signup: boolean;
}

export interface ActionItem {
  task: string;
  owner: string;
  deadline?: string;
}

export interface MeetingSummary {
  overview: string;
  key_points: string[];
  decisions: string[];
  action_items: ActionItem[];
  topics: string[];
}

export type MeetingStatus =
  | "scheduled"
  | "joining"
  | "waiting_room"
  | "in_call"
  | "processing"
  | "completed"
  | "failed";

export interface Meeting {
  id: string;
  title: string;
  meet_url: string;
  source: "manual" | "calendar" | "upload";
  status: MeetingStatus;
  error_message?: string;
  scheduled_start?: string;
  scheduled_end?: string;
  started_at?: string;
  ended_at?: string;
  duration_sec: number;
  language: string;
  has_audio: boolean;
  summary?: MeetingSummary;
  created_at: string;
}

export interface TranscriptSegment {
  id: number;
  seq: number;
  speaker_name: string;
  start_sec: number;
  end_sec: number;
  text: string;
}

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface SearchHit {
  meeting_id: string;
  meeting_title: string;
  start_sec: number;
  end_sec: number;
  content: string;
  score: number;
}

export interface BotLoginState {
  active: boolean;
  status: "idle" | "starting" | "ready" | "success" | "error";
  url?: string;
  image_b64?: string;
  error?: string;
}
