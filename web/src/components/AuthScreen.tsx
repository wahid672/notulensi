import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, RefreshCw, ShieldCheck } from "lucide-react";
import { api, setToken } from "../api";
import type { Capabilities, CaptchaChallenge, User } from "../types";
import { BrandLogo } from "./BrandLogo";

interface Props {
  caps: Capabilities | null;
  initialMode?: "login" | "register";
  onBackHome: () => void;
  onAuthenticated: (user: User) => void;
}

export function AuthScreen({
  caps,
  initialMode = "login",
  onBackHome,
  onAuthenticated,
}: Props) {
  const canRegister = caps?.allow_signup ?? true;
  const [mode, setMode] = useState<"login" | "register">(
    initialMode === "register" && canRegister ? "register" : "login"
  );
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [captcha, setCaptcha] = useState<CaptchaChallenge | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadCaptcha() {
    try {
      const c = await api.getCaptcha();
      setCaptcha(c);
      setCaptchaAnswer("");
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadCaptcha();
  }, [mode]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!captcha) {
      await loadCaptcha();
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res =
        mode === "login"
          ? await api.login({
              email,
              password,
              captcha_token: captcha.token,
              captcha_answer: captchaAnswer,
            })
          : await api.register({
              email,
              name,
              password,
              captcha_token: captcha.token,
              captcha_answer: captchaAnswer,
            });
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Autentikasi gagal");
      await loadCaptcha();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col justify-center px-4 py-10">
      <div className="w-full max-w-md mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-950 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Kembali ke Beranda
          </button>
          <BrandLogo size={28} />
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 shadow-sm">
          <div className="mb-6">
            <h1 className="text-xl font-bold text-zinc-950">
              {mode === "login" ? "Masuk ke Notulensi" : "Buat Akun Baru"}
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              {mode === "login"
                ? "Kelola catatan rapat, transkrip, dan Ask AI Anda."
                : "Daftar untuk mulai merekam dan meringkas rapat otomatis."}
            </p>
          </div>

          {canRegister && (
            <div className="grid grid-cols-2 rounded-xl bg-zinc-100 p-1 mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                  mode === "login"
                    ? "bg-white text-zinc-900 shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError("");
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                  mode === "register"
                    ? "bg-white text-zinc-900 shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                Buat Akun
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Wahid Alimudin"
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@perusahaan.com"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder-zinc-400 focus:border-teal-600 focus:outline-none"
              />
            </div>

            {/* Lightweight Math Captcha */}
            <div className="rounded-xl border border-zinc-200 bg-[#FAF9F6] p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-600 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                  Verifikasi Keamanan
                </span>
                <button
                  type="button"
                  onClick={() => void loadCaptcha()}
                  className="text-[11px] text-zinc-500 hover:text-zinc-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Ganti Soal
                </button>
              </div>
              <div className="flex items-center gap-3">
                <div className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm font-mono font-bold text-zinc-900 shrink-0">
                  {captcha?.question || "..."}
                </div>
                <input
                  type="number"
                  required
                  inputMode="numeric"
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value)}
                  placeholder="Jawaban"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !captcha}
              className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 py-2.5 text-sm font-semibold text-white shadow-xs transition cursor-pointer"
            >
              {loading
                ? "Memproses..."
                : mode === "login"
                  ? "Masuk"
                  : "Daftar Sekarang"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
