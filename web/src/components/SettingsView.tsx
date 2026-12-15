import { useState, type FormEvent } from "react";
import { Check, ExternalLink, KeyRound, Plus, RefreshCw, Trash2, User as UserIcon } from "lucide-react";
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
  const [keyLabel, setKeyLabel] = useState("");
  const [groqKeysInput, setGroqKeysInput] = useState("");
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

  async function handleAddGroqKeys(e: FormEvent) {
    e.preventDefault();
    if (!groqKeysInput.trim()) return;
    setSavingKey(true);
    setMsg("");
    setErrMsg("");
    try {
      const updated = await api.addGroqKeys(keyLabel.trim(), groqKeysInput.trim());
      onUserUpdated(updated);
      setKeyLabel("");
      setGroqKeysInput("");
      setMsg("Groq API Key berhasil ditambahkan ke pool rotasi otomatis.");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Gagal menambahkan API key");
    } finally {
      setSavingKey(false);
    }
  }

  async function handleDeleteKey(keyId: string) {
    setSavingKey(true);
    setMsg("");
    setErrMsg("");
    try {
      const updated = await api.deleteGroqKey(keyId);
      onUserUpdated(updated);
      setMsg("Groq API Key dihapus.");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Gagal menghapus API key");
    } finally {
      setSavingKey(false);
    }
  }

  const keysList = user.groq_keys || [];

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-zinc-950">Pengaturan Akun</h1>
        <p className="text-sm text-zinc-500 mt-1">
          Kelola pool Groq API Key (auto-rotasi saat limit habis) serta preferensi profil Anda.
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

      {/* Multi-Key Groq Pool with Auto-Rotation */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-zinc-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-teal-700" /> Groq API Keys (Auto-Rotation)
            </h2>
            <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
              Tambahkan lebih dari 1 API Key agar sistem otomatis berpindah key jika salah satu
              mencapai batas kuota Groq (1.800 detik/jam atau RPM).{" "}
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noreferrer"
                className="text-teal-700 font-semibold hover:underline inline-flex items-center gap-0.5"
              >
                Buat di Groq Console <ExternalLink className="w-3 h-3" />
              </a>
            </p>
          </div>
          {keysList.length > 0 ? (
            <span className="rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-xs font-semibold text-teal-800 inline-flex items-center gap-1">
              <RefreshCw className="w-3 h-3" /> {keysList.length} Key Aktif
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

        {/* Saved keys list */}
        {keysList.length > 0 && (
          <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-[#FAF9F6] overflow-hidden">
            {keysList.map((k, idx) => (
              <div
                key={k.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-zinc-200 text-zinc-600">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 truncate">
                      {k.label || `Groq Key #${idx + 1}`}
                    </div>
                    <div className="text-[11px] font-mono text-zinc-500">{k.mask}</div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingKey}
                  onClick={() => void handleDeleteKey(k.id)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer shrink-0"
                  title="Hapus API key ini"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Add Key(s) Form */}
        <form onSubmit={handleAddGroqKeys} className="space-y-3 pt-1">
          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-1">
              Label Key (opsional)
            </label>
            <input
              type="text"
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              placeholder="Misal: Akun Gmail 2"
              className="w-full rounded-xl border border-zinc-300 bg-[#FAF9F6] px-3.5 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-1">
              Groq API Key (bisa tempel banyak sekaligus, 1 per baris)
            </label>
            <textarea
              rows={2}
              value={groqKeysInput}
              onChange={(e) => setGroqKeysInput(e.target.value)}
              placeholder={"gsk_xxxxxxxxxxxxxxxxxxxxxxxx\ngsk_yyyyyyyyyyyyyyyyyyyyyyyy"}
              className="w-full rounded-xl border border-zinc-300 bg-[#FAF9F6] px-3.5 py-2 text-xs font-mono text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={savingKey || !groqKeysInput.trim()}
            className="rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {savingKey ? "Menyimpan..." : "Tambah ke Pool API Key"}
          </button>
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
