import { useState, type FormEvent } from "react";
import { Check, ExternalLink, KeyRound, Trash2, User as UserIcon } from "lucide-react";
import { api } from "../api";
import type { Capabilities, User } from "../types";

interface Props {
  user: User;
  caps: Capabilities | null;
  onUserUpdated: (user: User) => void;
}

export function SettingsView({ user, caps, onUserUpdated }: Props) {
  const [name, setName] = useState(user.name);
  const [lang, setLang] = useState(user.preferred_language);
  const [groqKey, setGroqKey] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [msg, setMsg] = useState("");
  const [errMsg, setErrMsg] = useState("");

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setMsg("");
    setErrMsg("");
    try {
      const updated = await api.updateSettings({
        name,
        preferred_language: lang,
      });
      onUserUpdated(updated);
      setMsg("Pengaturan profil berhasil disimpan.");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Gagal menyimpan profil");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSaveGroqKey(e: FormEvent) {
    e.preventDefault();
    if (!groqKey.trim()) return;
    setSavingKey(true);
    setMsg("");
    setErrMsg("");
    try {
      const updated = await api.updateGroqKey(groqKey.trim());
      onUserUpdated(updated);
      setGroqKey("");
      setMsg("Groq API Key pribadi berhasil disimpan.");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Gagal menyimpan API key");
    } finally {
      setSavingKey(false);
    }
  }

  async function handleClearGroqKey() {
    setSavingKey(true);
    setMsg("");
    setErrMsg("");
    try {
      const updated = await api.updateGroqKey("");
      onUserUpdated(updated);
      setMsg("Groq API Key pribadi dihapus.");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Gagal menghapus API key");
    } finally {
      setSavingKey(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-zinc-950">Pengaturan Akun</h1>
        <p className="text-sm text-zinc-500 mt-1">
          Atur Groq API Key pribadi Anda untuk transkrip & ringkasan AI, serta preferensi bahasa.
        </p>
      </div>

      {msg && (
        <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-2.5 text-xs font-medium text-teal-800">
          {msg}
        </div>
      )}
      {errMsg && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-medium text-rose-700">
          {errMsg}
        </div>
      )}

      {/* Personal Groq API Key */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-zinc-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-teal-700" /> Groq API Key Pribadi
            </h2>
            <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
              Setiap akun menggunakan Groq API Key masing-masing untuk Whisper STT dan ringkasan AI.{" "}
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noreferrer"
                className="text-teal-700 font-semibold hover:underline inline-flex items-center gap-0.5"
              >
                Buat gratis di Groq Console <ExternalLink className="w-3 h-3" />
              </a>
            </p>
          </div>
          {user.groq_key_set ? (
            <span className="rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
              Terpasang ({user.groq_key_mask})
            </span>
          ) : caps?.server_groq_fallback ? (
            <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              Pakai Fallback Server
            </span>
          ) : (
            <span className="rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
              Belum Diatur
            </span>
          )}
        </div>

        <form onSubmit={handleSaveGroqKey} className="space-y-3">
          <input
            type="password"
            value={groqKey}
            onChange={(e) => setGroqKey(e.target.value)}
            placeholder={
              user.groq_key_set
                ? "Masukkan Groq API Key baru untuk mengganti..."
                : "gsk_xxxxxxxxxxxxxxxxxxxxxxxx"
            }
            className="w-full rounded-xl border border-zinc-300 bg-[#FAF9F6] px-3.5 py-2.5 text-sm font-mono text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={savingKey || !groqKey.trim()}
              className="rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {savingKey ? "Menyimpan..." : "Simpan API Key"}
            </button>
            {user.groq_key_set && (
              <button
                type="button"
                disabled={savingKey}
                onClick={handleClearGroqKey}
                className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Hapus Key
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Profile & Language */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4 shadow-2xs"
      >
        <h2 className="text-base font-bold text-zinc-900 flex items-center gap-2">
          <UserIcon className="w-4 h-4 text-teal-700" /> Profil & Bahasa
        </h2>

        <div>
          <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
            Nama Tampilan
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-zinc-300 bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-zinc-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
            Bahasa Transkrip Default
          </label>
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            className="w-full rounded-xl border border-zinc-300 bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-zinc-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          >
            <option value="">Deteksi Otomatis (Disarankan)</option>
            <option value="id">Bahasa Indonesia (id)</option>
            <option value="en">English (en)</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={savingProfile}
          className="rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          {savingProfile ? "Menyimpan..." : "Simpan Profil"}
        </button>
      </form>
    </div>
  );
}
