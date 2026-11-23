# TEMUAN KEAMANAN — kredensial plaintext di config DSH

**Berkas:** `~/.dsh/profiles/dsh-tui/cordis.patch.yml`, blok `mcp-google-workspace`
**Izin berkas:** `-rw-------` (600) — benar, hanya pemilik yang bisa baca.

Tiga nilai kredensial ditulis langsung sebagai env var di config:

| Variabel | Jenis | Status |
|---|---|---|
| `GOOGLE_WORKSPACE_CLIENT_ID` | OAuth client id | plaintext di config |
| `GOOGLE_WORKSPACE_CLIENT_SECRET` | **OAuth client secret** | **plaintext di config** |
| `GOOGLE_WORKSPACE_REFRESH_TOKEN` | **refresh token** | **plaintext di config** |

Nilai sengaja **tidak** dikutip di dokumen ini. Yang perlu diketahui manusia: nilainya ada di berkas config yang bisa terbaca oleh proses apa pun yang berjalan sebagai user ini, dan berpotensi ikut tersalin bila profil DSH di-backup atau dibagikan.

**Risiko konkret:**
- `cordis.patch.yml.bak-*` — ada 16 berkas backup di direktori yang sama, dan **5 di antaranya memuat `CLIENT_SECRET` + `REFRESH_TOKEN` yang sama** (dihitung dengan `grep -l`, nilai tidak dicetak). Satu lagi: `cordis.patch.yml.pre-orchestration-reset` juga memuatnya. Backup lebih mungkin tersalin ke tempat lain daripada berkas aktif.
- `~/.dsh/profiles/dsh-tui/` adalah direktori profil yang normalnya bisa dibagikan/diarsipkan saat memindahkan mesin.
- Kebijakan global (`AGENTS.md`, bagian Secrets) menyatakan kredensial tidak boleh masuk config. Config ini melanggarnya.

**Catatan:** refresh token adalah kredensial jangka panjang; mencabutnya mengharuskan alur OAuth ulang. Client secret Google OAuth juga bisa dipakai untuk menyamar sebagai aplikasi ini.

**Rekomendasi (butuh keputusan manusia, tidak dikerjakan):**
1. Pindahkan ketiga nilai ke berkas env terpisah dengan izin 600 di luar direktori profil.
2. Ganti dengan referensi env (`apiKeyEnv`-style) bila MCP client mendukungnya; bila tidak, gunakan pembungkus `env $(cat ...)`.
3. Audit 16 berkas `cordis.patch.yml.bak-*` (5 memuat kredensial) + `cordis.patch.yml.pre-orchestration-reset` — hapus yang memuat kredensial atau pastikan tidak pernah ikut terarsip.
4. Pertimbangkan rotasi refresh token dan client secret.

**Tidak dikerjakan karena:** mengubah config di luar repo adalah titik henti manusia, dan mencabut/mengganti kredensial adalah operasi yang tidak boleh dilakukan agent tanpa instruksi eksplisit.

---

## Tambahan 2026-11-06 — ekspresi `!!js` rusak, kredensial jadi literal inline

Ditemukan oleh review independen saat migrasi `ocp/*` -> `oc/*`, lalu diverifikasi
ulang. **Bukan akibat migrasi** — dibuktikan dengan hash blok itu sebelum vs
sesudah migrasi: `17900c672827aa46` di kedua sisi, identik.

**Apa yang berubah.** Ketiga env var seharusnya berisi ekspresi murni
`!!js process.env.GOOGLE_WORKSPACE_*`. Yang ada sekarang:

| Variabel | Seharusnya | Kenyataannya (bentuk, bukan nilai) |
|---|---|---|
| `GOOGLE_WORKSPACE_CLIENT_ID` | ekspresi ~21 char | 43 char: ekspresi + ekor literal 22 char (berakhir tanda kutip) |
| `GOOGLE_WORKSPACE_CLIENT_SECRET` | ekspresi | 47 char (masih ekspresi murni — OK) |
| `GOOGLE_WORKSPACE_REFRESH_TOKEN` | ekspresi | 47 char: ekspresi + ekor literal 58 char |

Konsekuensinya dua lapis:

1. **Fungsional:** nilai yang dievaluasi bukan nilai asli. `CLIENT_ID` dan
   `REFRESH_TOKEN` berakhir sebagai string yang isinya potongan literal, bukan
   nilai dari environment. Artinya `mcp-google-workspace` kemungkinan
   **tidak akan login** walau env var diisi benar.
2. **Keamanan:** potongan itu adalah materi kredensial yang tertulis inline di
   dokumen, bukan rujukan. Variabel yang seharusnya hanya *merujuk* sekarang
   *memuat*.

**Kapan muncul.** Berdasarkan `mtime` + bentuk per-baris: bersih di
`bak-roster-20261104T094032` (4 Nov 09:40), rusak di `bak-agyquota-20261104T152712`
(4 Nov 15:27) dan di semua berkas sesudahnya.

**Rekomendasi tambahan (tetap butuh keputusan manusia):**
5. Perbaiki ketiga baris kembali menjadi ekspresi murni, dan hapus baris ekor
   literal yang menggantung.
6. Karena potongan kredensial sudah tertulis inline di beberapa berkas, rotasi
   refresh token menjadi lebih mendesak daripada temuan awal — perlakukan
   token ini sebagai sudah bocor ke disk.

**Tidak dikerjakan karena:** nilainya menyangkut kredensial hidup; memperbaikinya
butuh keputusan manusia tentang rotasi, dan agent dilarang membaca/menulis
kredensial tanpa instruksi eksplisit.

