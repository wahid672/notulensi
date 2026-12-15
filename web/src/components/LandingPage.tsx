import {
  ArrowRight,
  CheckCircle2,
  Chrome,
  FileAudio,
  KeyRound,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { BrandLogo } from "./BrandLogo";

interface Props {
  onNavigateLogin: (mode?: "login" | "register") => void;
  allowSignup: boolean;
}

export function LandingPage({ onNavigateLogin, allowSignup }: Props) {
  return (
    <div className="min-h-screen bg-[#FAF9F6] text-zinc-900 flex flex-col">
      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-[#FAF9F6]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <BrandLogo subtitle="Catatan Rapat AI" />

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-600">
            <a href="#fitur" className="hover:text-zinc-950 transition">
              Fitur
            </a>
            <a href="#cara-kerja" className="hover:text-zinc-950 transition">
              Cara Kerja
            </a>
            <a href="#keamanan" className="hover:text-zinc-950 transition">
              Privasi & SaaS
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => onNavigateLogin("login")}
              className="rounded-lg px-3.5 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-200/60 transition cursor-pointer"
            >
              Masuk
            </button>
            {allowSignup && (
              <button
                onClick={() => onNavigateLogin("register")}
                className="rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-sm font-semibold text-white shadow-xs transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                Daftar Gratis
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16 md:pt-20 md:pb-24">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-300/70 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                <Chrome className="w-3.5 h-3.5" />
                Tanpa Bot Masuk Room • Langsung via Ekstensi Chrome
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-zinc-950 leading-[1.12]">
                Fokus diskusi di Google Meet, biar{" "}
                <span className="text-teal-700">Notulensi</span> yang mencatat.
              </h1>

              <p className="text-base sm:text-lg text-zinc-600 leading-relaxed max-w-xl">
                Rekam audio rapat langsung dari tab Chrome Anda—lengkap dengan suara
                mikrofon dan deteksi nama pembicara—lalu dapatkan transkrip, ringkasan
                keputusan, <em>action items</em>, dan asisten Tanya AI dalam hitungan detik.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  onClick={() => onNavigateLogin(allowSignup ? "register" : "login")}
                  className="rounded-xl bg-teal-700 hover:bg-teal-800 px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition inline-flex items-center gap-2 cursor-pointer"
                >
                  {allowSignup ? "Buat Akun Sekarang" : "Masuk ke Dashboard"}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onNavigateLogin("login")}
                  className="rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 px-5 py-3.5 text-sm font-semibold text-zinc-800 transition cursor-pointer"
                >
                  Sudah Punya Akun
                </button>
              </div>

              <div className="pt-2 flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium text-zinc-500">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-teal-700" />
                  Bahasa Indonesia & Inggris
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-teal-700" />
                  Pakai Groq API Key Sendiri
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-teal-700" />
                  Upload MP3 / MP4 / M4A
                </span>
              </div>
            </div>

            {/* Realistic Editorial Product Preview */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-zinc-200 bg-white shadow-xl shadow-zinc-200/60 overflow-hidden">
                <div className="border-b border-zinc-100 bg-zinc-50/80 px-5 py-3.5 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-bold text-zinc-900">
                      Sinkronisasi Produk Q4 — Tim Engineering
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Direkam via Chrome Extension • 38:14 • ID
                    </div>
                  </div>
                  <span className="rounded-full bg-teal-50 border border-teal-200 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                    Selesai
                  </span>
                </div>

                <div className="p-5 space-y-4">
                  <div className="rounded-xl bg-[#FAF9F6] border border-zinc-200/80 p-4">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700 mb-1.5">
                      Ringkasan Eksekutif
                    </div>
                    <p className="text-xs sm:text-sm text-zinc-700 leading-relaxed">
                      Tim sepakat merilis pembaruan pembayaran QRIS pada Jumat pukul 20.00 WIB
                      setelah uji beban selesai. Bagian dokumentasi API ditugaskan kepada Rina.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                      Action Items
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-xs">
                      <span className="text-zinc-800">Finalisasi load test endpoint QRIS</span>
                      <span className="shrink-0 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 font-semibold text-amber-800">
                        Budi • Kamis
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-xs">
                      <span className="text-zinc-800">Update changelog & panduan CS</span>
                      <span className="shrink-0 rounded-md bg-teal-50 border border-teal-200 px-2 py-0.5 font-semibold text-teal-800">
                        Rina • Jumat
                      </span>
                    </div>
                  </div>

                  <div className="border-t border-zinc-100 pt-3 space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                      Cuplikan Transkrip
                    </div>
                    <div className="text-xs text-zinc-700">
                      <span className="font-semibold text-teal-700">Budi</span>{" "}
                      <span className="font-mono text-[10px] text-zinc-400">[14:22]</span>{" "}
                      Pastikan retry webhook aktif maksimal 3 kali sebelum gagal permanen.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="fitur" className="border-t border-zinc-200 bg-white py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950">
                Semua alur catatan rapat dalam satu workspace rapi
              </h2>
              <p className="text-sm sm:text-base text-zinc-600 mt-2">
                Dirancang ringan untuk pemakaian harian tanpa bot mengganggu di ruang rapat.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <FeatureCard
                icon={<Chrome className="w-5 h-5 text-teal-700" />}
                title="Ekstensi Chrome Praktis"
                desc="Unduh langsung dari dashboard. Rekam tab Google Meet + mikrofon Anda tanpa pernah diblokir waiting room."
              />
              <FeatureCard
                icon={<FileAudio className="w-5 h-5 text-teal-700" />}
                title="Transkrip Cepat & Akurat"
                desc="Audio otomatis dikompresi ke Opus 16kHz dan diproses Groq Whisper beserta label nama pembicara."
              />
              <FeatureCard
                icon={<Sparkles className="w-5 h-5 text-amber-700" />}
                title="Ringkasan & Action Items"
                desc="Ekstrak poin diskusi, keputusan rapat, penanggung jawab tugas, dan salin ke Markdown dalam sekali klik."
              />
              <FeatureCard
                icon={<MessageSquareText className="w-5 h-5 text-teal-700" />}
                title="Tanya AI Lintas Rapat"
                desc="Cari keputusan minggu lalu atau tanya detail rapat tertentu lengkap dengan rujukan timestamp [MM:SS]."
              />
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="cara-kerja" className="border-t border-zinc-200 py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <h2 className="text-2xl font-bold text-zinc-950 mb-8">
              Mulai dalam 3 langkah sederhana
            </h2>
            <div className="grid md:grid-cols-3 gap-6">
              <StepCard
                step="01"
                title="Daftar & Isi Groq API Key"
                desc="Masuk ke akun Anda lalu masukkan Groq API Key pribadi di menu Pengaturan (tersedia kuota gratis di console.groq.com)."
              />
              <StepCard
                step="02"
                title="Pasang Ekstensi Chrome"
                desc="Download paket ekstensi ZIP langsung dari dashboard, aktifkan Developer Mode di Chrome, lalu Load Unpacked."
              />
              <StepCard
                step="03"
                title="Rekam & Baca Notulen"
                desc="Klik Start Recording saat Google Meet dimulai. Setelah selesai, audio otomatis terunggah dan diringkas rapi."
              />
            </div>
          </div>
        </section>

        {/* Privacy / BYOK */}
        <section id="keamanan" className="border-t border-zinc-200 bg-white py-14">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 grid md:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-zinc-200 bg-[#FAF9F6] p-6 flex gap-4">
              <div className="h-10 w-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5 text-teal-700" />
              </div>
              <div>
                <h3 className="font-bold text-zinc-900">Bring Your Own Groq API Key</h3>
                <p className="text-sm text-zinc-600 mt-1 leading-relaxed">
                  Setiap akun menyimpan Groq API Key miliknya sendiri. Kuota transkrip dan
                  ringkasan sepenuhnya terpisah dan terkontrol oleh masing-masing pengguna.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-[#FAF9F6] p-6 flex gap-4">
              <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-amber-700" />
              </div>
              <div>
                <h3 className="font-bold text-zinc-900">Data Terisolasi & Terlindungi</h3>
                <p className="text-sm text-zinc-600 mt-1 leading-relaxed">
                  Akses login dilindungi rate limiter dan CAPTCHA matematika, serta rekaman
                  audio tiap akun tersimpan terpisah dalam database workspace Anda.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-200 bg-[#FAF9F6] py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <BrandLogo size={26} />
          <div className="flex items-center gap-5">
            <button
              onClick={() => onNavigateLogin("login")}
              className="hover:text-zinc-900 cursor-pointer"
            >
              Masuk
            </button>
            {allowSignup && (
              <button
                onClick={() => onNavigateLogin("register")}
                className="hover:text-zinc-900 cursor-pointer"
              >
                Daftar
              </button>
            )}
            <span>© {new Date().getFullYear()} Notulensi</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-[#FAF9F6] p-5 space-y-2.5">
      <div className="h-10 w-10 rounded-xl bg-white border border-zinc-200 flex items-center justify-center shadow-2xs">
        {icon}
      </div>
      <h3 className="font-bold text-zinc-900 text-sm">{title}</h3>
      <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">{desc}</p>
    </div>
  );
}

function StepCard({
  step,
  title,
  desc,
}: {
  step: string;
  title: string;
  desc: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-2">
      <span className="font-mono text-xs font-bold text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-md inline-block">
        LANGKAH {step}
      </span>
      <h3 className="font-bold text-zinc-900 text-base pt-1">{title}</h3>
      <p className="text-sm text-zinc-600 leading-relaxed">{desc}</p>
    </div>
  );
}
