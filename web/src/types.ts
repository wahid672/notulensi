export interface GroqKeyEntry {
  id: string;
  label: string;
  mask: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: "superadmin" | "user";
  is_active: boolean;
  preferred_language: string;
  groq_keys: GroqKeyEntry[];
  groq_key_set: boolean;
  groq_key_mask?: string;
  meeting_count?: number;
  created_at: string;
}

export interface Capabilities {
  server_groq_fallback: boolean;
  embedding_configured: boolean;
  allow_signup: boolean;
}

export interface CaptchaChallenge {
  question: string;
  token: string;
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

export type MeetingStatus = "processing" | "completed" | "failed";

export interface Meeting {
  id: string;
  title: string;
  source: "extension" | "upload";
  status: MeetingStatus;
  error_message?: string;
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

export interface ChatSession {
  id: string;
  meeting_id?: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: number;
  session_id?: string;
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
