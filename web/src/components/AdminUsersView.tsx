import { useEffect, useState, type FormEvent } from "react";
import { Edit2, Plus, Shield, Trash2, Users, X } from "lucide-react";
import { api } from "../api";
import type { User } from "../types";

interface Props {
  currentUser: User;
}

export function AdminUsersView({ currentUser }: Props) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);

  async function loadUsers() {
    setLoading(true);
    setError("");
    try {
      setUsers(await api.adminListUsers());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat daftar user");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  async function toggleActive(u: User) {
    if (u.id === currentUser.id) return;
    try {
      const updated = await api.adminUpdateUser(u.id, {
        name: u.name,
        role: u.role,
        is_active: !u.is_active,
      });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, ...updated } : x)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui status");
    }
  }

  async function handleDelete(u: User) {
    if (u.id === currentUser.id) return;
    if (!confirm(`Hapus user ${u.email} beserta seluruh rapat dan rekamannya?`)) return;
    try {
      await api.adminDeleteUser(u.id);
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus user");
    }
  }

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-950 flex items-center gap-2">
            <Users className="w-5 h-5 text-teal-700" /> Kelola Pengguna
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Panel Super Admin untuk menambah, menonaktifkan, atau mereset password pengguna.
          </p>
        </div>

        <button
          onClick={() => setShowCreate(true)}
          className="rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Tambah User
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-zinc-500 py-8">Memuat daftar user...</div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-2xs">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Pengguna</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Groq Key</th>
                  <th className="px-4 py-3">Rapat</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  return (
                    <tr key={u.id} className="hover:bg-zinc-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-zinc-900">{u.name}</div>
                        <div className="text-xs text-zinc-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                            u.role === "superadmin"
                              ? "bg-amber-50 text-amber-800 border-amber-200"
                              : "bg-zinc-100 text-zinc-700 border-zinc-200"
                          }`}
                        >
                          {u.role === "superadmin" && <Shield className="w-3 h-3" />}
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          disabled={isSelf}
                          onClick={() => void toggleActive(u)}
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition ${
                            isSelf ? "cursor-default" : "cursor-pointer"
                          } ${
                            u.is_active
                              ? "bg-teal-50 text-teal-800 border-teal-200"
                              : "bg-rose-50 text-rose-700 border-rose-200"
                          }`}
                        >
                          {u.is_active ? "Aktif" : "Nonaktif"}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-600">
                        {u.groq_key_set ? (
                          <span className="font-mono text-teal-700">{u.groq_key_mask}</span>
                        ) : (
                          <span className="text-zinc-400">Belum diisi</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-zinc-700">
                        {u.meeting_count ?? 0}
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5">
                        <button
                          onClick={() => setEditingUser(u)}
                          className="rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit2 className="w-3 h-3" /> Edit
                        </button>
                        {!isSelf && (
                          <button
                            onClick={() => void handleDelete(u)}
                            className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 p-1.5 text-rose-700 inline-flex items-center cursor-pointer"
                            title="Hapus user"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {users.map((u) => {
              const isSelf = u.id === currentUser.id;
              return (
                <div
                  key={u.id}
                  className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-zinc-900 truncate">{u.name}</div>
                      <div className="text-xs text-zinc-500 truncate">{u.email}</div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border shrink-0 ${
                        u.role === "superadmin"
                          ? "bg-amber-50 text-amber-800 border-amber-200"
                          : "bg-zinc-100 text-zinc-700 border-zinc-200"
                      }`}
                    >
                      {u.role}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs text-zinc-600">
                    <span>Rapat: <strong>{u.meeting_count ?? 0}</strong></span>
                    <span>•</span>
                    <span>Groq: {u.groq_key_set ? u.groq_key_mask : "Belum diisi"}</span>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-zinc-100">
                    <button
                      disabled={isSelf}
                      onClick={() => void toggleActive(u)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                        u.is_active
                          ? "bg-teal-50 text-teal-800 border-teal-200"
                          : "bg-rose-50 text-rose-700 border-rose-200"
                      }`}
                    >
                      {u.is_active ? "Aktif" : "Nonaktif"}
                    </button>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setEditingUser(u)}
                        className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700"
                      >
                        Edit
                      </button>
                      {!isSelf && (
                        <button
                          onClick={() => void handleDelete(u)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {showCreate && (
        <UserFormModal
          title="Tambah User Baru"
          onClose={() => setShowCreate(false)}
          onSubmit={async (payload) => {
            const created = await api.adminCreateUser({
              email: payload.email,
              name: payload.name,
              password: payload.password,
              role: payload.role,
            });
            setUsers((prev) => [...prev, created]);
            setShowCreate(false);
          }}
        />
      )}

      {editingUser && (
        <UserFormModal
          title={`Edit ${editingUser.email}`}
          existing={editingUser}
          isSelf={editingUser.id === currentUser.id}
          onClose={() => setEditingUser(null)}
          onSubmit={async (payload) => {
            const updated = await api.adminUpdateUser(editingUser.id, {
              name: payload.name,
              role: payload.role,
              is_active: payload.is_active,
              password: payload.password || undefined,
            });
            setUsers((prev) =>
              prev.map((x) => (x.id === editingUser.id ? { ...x, ...updated } : x))
            );
            setEditingUser(null);
          }}
        />
      )}
    </div>
  );
}

function UserFormModal({
  title,
  existing,
  isSelf = false,
  onClose,
  onSubmit,
}: {
  title: string;
  existing?: User;
  isSelf?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    email: string;
    name: string;
    password: string;
    role: "user" | "superadmin";
    is_active: boolean;
  }) => Promise<void>;
}) {
  const [email, setEmail] = useState(existing?.email || "");
  const [name, setName] = useState(existing?.name || "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "superadmin">(existing?.role || "user");
  const [isActive, setIsActive] = useState(existing?.is_active ?? true);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setSaving(true);
    try {
      await onSubmit({ email, name, password, role, is_active: isActive });
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Gagal menyimpan user");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-zinc-900">{title}</h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-800 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          {!existing && (
            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-1">Nama</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-1">
              {existing ? "Password Baru (kosongkan jika tidak diubah)" : "Password"}
            </label>
            <input
              type="password"
              required={!existing}
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          {!isSelf && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as "user" | "superadmin")}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="user">user</option>
                  <option value="superadmin">superadmin</option>
                </select>
              </div>
              {existing && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">Status</label>
                  <select
                    value={isActive ? "true" : "false"}
                    onChange={(e) => setIsActive(e.target.value === "true")}
                    className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="true">Aktif</option>
                    <option value="false">Nonaktif</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {err && <p className="text-xs text-rose-600 font-medium">{err}</p>}

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 py-2.5 text-sm font-semibold text-white cursor-pointer"
          >
            {saving ? "Menyimpan..." : "Simpan"}
          </button>
        </form>
      </div>
    </div>
  );
}
