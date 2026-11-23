# H1 — Definisi Harness yang Bagus, dan Cara Memaksimalkan DSH

> Ditulis 8 November 2026. Menjawab langsung: **apa definisi harness yang bagus**, dan **bagaimana membuat DSH-nya maksimal**.
>
> Semua klaim dirujuk ke `new/M*`, `new/D*`, dan kode yang sudah diverifikasi.

---

## Bagian 1 — Definisi

### 1.1 Definisi kerja

> **Harness adalah lapisan perangkat lunak antara model dan dunia, yang menentukan apa yang model lihat, apa yang bisa ia lakukan, dan apa yang terjadi setelahnya.**

Tiga fungsi, tidak lebih:

| Fungsi | Wujudnya |
|---|---|
| **Apa yang dilihat** | system prompt, tool schema, riwayat, hasil tool |
| **Apa yang bisa dilakukan** | tool, perintah, delegasi, batas izin |
| **Apa yang terjadi setelahnya** | pencatatan, verifikasi, pemulihan, proyeksi |

**Model tidak berubah. Harness yang berubah.** Karena itu variansi hasil antar-harness besar (M1).

### 1.2 Definisi **harness yang bagus**

Bukan "yang paling banyak fitur". Bukan "yang paling pintar prompt-nya".

> **Harness yang bagus adalah harness yang membuat model bekerja di dalam batas kemampuannya, dan mengubah ketidakmampuan menjadi kegagalan yang murah dan terlihat.**

Tiga kata kuncinya:

**a. "Di dalam batas kemampuannya"**
Konteks tidak melebihi titik di mana model mulai bodoh (M1 §2). Tool tidak melebihi jumlah yang membuat pemilihan kacau (M2 K2).

**b. "Kegagalan yang murah"**
Kalau model salah, biayanya kecil. Ini berarti: langkah pendek, konteks awal kecil, cache dipakai, verifikasi deterministik menangkap lebih awal.

**c. "Kegagalan yang terlihat"**
Bukan gagal diam-diam. Truncation diberi metadata eksak (`Omitted.exact`, D10). Percobaan gagal dicatat (`assistant/attempt`, D6). Error tidak dibersihkan dari konteks (M2 K3).

**Harness yang bagus tidak membuat model lebih pintar. Ia membuat kesalahan model tidak mahal dan tidak tersembunyi.**

### 1.3 Anti-definisi: apa yang **bukan** harness bagus

| Bukan ini | Mengapa |
|---|---|
| Harness dengan prompt terpanjang | Prompt panjang = preamble besar = biaya per langkah naik (W) |
| Harness dengan tool terbanyak | BFCL: setiap model lebih buruk dengan >1 tool (M2 K2) |
| Harness yang menyembunyikan error | Model tidak belajar, mengulang kesalahan |
| Harness yang memaksa satu model | Bergantung task; tidak ada juara universal (U) |
| Harness yang mengklaim "model-agnostic" | Efisiensi invariant model, tapi **kualitas tergantung kapabilitas** (R1 §4.3) |

---

## Bagian 2 — Lima sifat harness bagus (terukur)

Ini yang bisa diuji, bukan slogan.

### S1 — Prefix stabil

**Definisi:** byte pertama yang berubah pada prompt turn N+1 selalu berada di awal blok terbaru.

**Ukur:** first-changed-byte diff pada 50 turn (M4 langkah 4).

**Target:** break per turn < 3% (Neuralwatt: klien terbaik 1%, terburuk 3%).

**Cara mencapainya (DSH sudah punya):**
- `SECTION_ORDERS` numerik (D5, D12)
- Fakta volatil ke pesan user di akhir (D5 §2)
- `PromptAssembly { sections, tools }` satu titik (D9 §1)

**Yang masih perlu diperbaiki di DSH:** plan mode mengubah prefix dari order 500 (D11). Diterima sadar, tapi tetap biaya.

---

### S2 — Konteks tumbuh lambat

**Definisi:** `g` (pertumbuhan token per panggilan) kecil.

**Ukur:** regresi `T/L = P + g(L−1)/2` (M4 langkah 1, W).

**Patokan:** DSH punya `compaction-basic` dengan threshold **0,8** dan retain **0,16** (D12, terverifikasi kode).

**Cara mencapainya:**
- `compaction-tool-result-pruner` **sebelum** compaction penuh (D5 §4)
- Hasil tool disimpan + referensi, bukan dikirim penuh (M2 K4)
- `Omitted.exact` agar model tahu apa yang hilang (D10 §3)

---

### S3 — Kegagalan terlihat dan murah

**Definisi:** setiap kegagalan (a) tercatat, (b) tidak merusak riwayat, (c) biayanya terbatas.

**Cara mencapainya (DSH sudah punya):**
- `assistant/attempt` terpisah dari `assistant/message` (D6 §2)
- `tool/call` dicatat **sebelum** eksekusi (D4 §2.1)
- Retry hanya kalau `surface.replaceGeneration` naik (D10 §2.4)
- Pembatalan mencatat pasangan sintetis `tool/call` + `tool/result` aborted (D10 §2.5)

**Yang perlu ditambah:** budget eksplisit (langkah, waktu, biaya) — DSH punya `agent/turn-stopping` tapi angkanya belum ditemukan.

---

### S4 — Kebijakan tidak bisa dilewati

**Definisi:** kebijakan kritis ditegakkan **di luar** kendali model dan plugin.

**Cara mencapainya (DSH sudah punya, terverifikasi kode):**
```typescript
export type ToolGuard = (execution) => string | undefined;
```
Guard monotonik: **tidak punya hasil "allow"**, jadi urutan listener tidak bisa mengubah penolakan menjadi izin (D12 §2).

**Prinsip:** kalau kebijakan bisa dilewati dengan menambah plugin, itu bukan kebijakan.

---

### S5 — Semua yang dilihat model tercatat

**Definisi:** request dapat direkonstruksi dari log.

**Cara mencapainya (DSH):** `deriveMessages()` memproyeksikan riwayat dari log peristiwa (D6 §1). Invarian "model-visible means logged".

⚠️ **Catatan jujur:** verifikasi ke kode **tidak menemukan assertion** untuk invarian ini (D12 §4). Mungkin ditegakkan lewat tipe atau test — belum dipastikan.

**Kalau mau membangun dari nol:** tegakkan dengan assertion yang gagal saat dilanggar, jangan hanya konvensi.

---

## Bagian 3 — Bagaimana memaksimalkan DSH

### 3.1 Yang DSH sudah lakukan benar (jangan diubah)

| Aspek | Mekanisme | Bukti |
|---|---|---|
| Urutan prompt deterministik | `SECTION_ORDERS` 32 entri | D12 terverifikasi |
| Fakta volatil di suffix | "Current runtime context" + supersede | D5 §2 |
| Satu titik assembly | `PromptAssembly { sections, tools }` | D9 §1 |
| Guard monotonik | tipe tanpa `allow` | D12 terverifikasi |
| Log sebagai sumber | `deriveMessages()` | D6 §1 |
| Pisah attempt vs message | `assistant/attempt` | D6 §2 |
| Prune sebelum compact | dua plugin terpisah | D5 §4 |
| Compaction cache-safe | prefix identik + instruksi di akhir | D5 §3 |
| Fail-closed approval | "absent or unanswerable: deny" | D4 §2.3 |
| Delegasi terisolasi | subagent punya context sendiri | D7 §3.2 |

### 3.2 Yang perlu dikonfigurasi untuk maksimal

**a. Threshold compaction**

Default `0,8` / `0,16` (terverifikasi). Untuk sesi panjang, turunkan threshold agar compaction terjadi lebih awal — tapi ingat: setiap compaction adalah cache break dari titik state.

**b. Tool yang di-mount**

20 paket tool tersedia, tapi hanya 12 punya seksi prompt (D4 §4). Tool tanpa seksi prompt lebih murah tapi mungkin kurang panduan.

**Saran:** mount hanya tool yang dipakai. Setiap tool tambahan = schema + mungkin seksi prompt = preamble lebih besar.

**c. Delegasi ke model murah**

DSH punya `ctx.subagentModelSelection` (D2 §3.1). Pola dari R1:
- Orkestrator: model mahal
- Subagent: model murah, konteks terisolasi
- Gate: tool bash yang menjalankan tes

**Keuntungan DSH:** subagent punya cache sendiri → delegasi tidak merusak cache orkestrator (R1 §8.3).

**d. Memory dan skill**

`ctx.skills` (3 paket), `ctx.sessionTitle`, `AGENTS.md` baseline. Ini masuk sebagai pesan user di akhir (D5 §2.1), jadi **tidak merusak prefix**.

### 3.3 Yang perlu diperbaiki (kalau mau lebih baik dari default)

**a. Compaction berulang masih cache-miss dari posisi 0**

Ini masalah yang DSH sendiri akui di ADR `recallable-compaction` (status `proposed`, D9 §2).

Prefix sekarang: `[system][summary][tail]` — setiap pass menulis ulang summary → miss dari awal.

Alternatif yang diusulkan DSH: `[system][stubs…][state][tail]` dengan stub beku.

**Status:** belum diimplementasi. Kalau mau maksimal, ini yang ditunggu.

**b. Plan mode mengubah prefix di order 500**

Diterima sadar (D11), tapi biaya nyata. Mitigasi: aktifkan plan mode di awal sesi, bukan di tengah.

**c. Tidak ada angka latensi**

Arsitektur 30+ event per turn tanpa benchmark. Kalau latensi penting, harus diukur sendiri.

**d. Tidak ada titik ekstensi untuk verifikasi**

Verifikasi = tool biasa (D7 §6). Untuk sistem yang butuh gate kualitas, harus dibangun di atas event.

---

## Bagian 4 — Checklist: DSH maksimal

```
FONDASI (sudah benar, jangan diubah)
[x] SECTION_ORDERS numerik
[x] Volatil di suffix
[x] PromptAssembly satu titik
[x] Guard monotonik untuk kebijakan kritis
[x] Log sebagai sumber, attempt terpisah

KONFIGURASI (perlu disetel)
[ ] Mount hanya tool yang dipakai
[ ] Threshold compaction sesuai panjang sesi
[ ] Subagent pakai model murah
[ ] Gate verifikasi = tool bash + tes
[ ] Ukur laju eskalasi

PENGUKURAN (belum dilakukan)
[ ] Hitung P dan g (regresi T/L)
[ ] Hitung break-per-turn (target <3%)
[ ] Hitung token/pass, bukan token/trial
[ ] First-changed-byte diff pada 50 turn

YANG DITUNGGU (belum ada di DSH)
[ ] recallable-compaction (stub beku + state checkpoint)
[ ] Angka latensi arsitektur event
[ ] Titik ekstensi verifikasi
```

---

## Bagian 5 — Ringkasan satu paragraf

**Harness yang bagus** membuat model bekerja di dalam batas kemampuannya, dan mengubah ketidakmampuan menjadi **kegagalan yang murah dan terlihat**. Ukurannya lima: prefix stabil, konteks tumbuh lambat, kegagalan terlihat, kebijakan tak bisa dilewati, semua tercatat.

**DSH sudah sangat baik** di empat dari lima (S1, S3, S4, S5), dan cukup di S2. Yang perlu dikonfigurasi: tool yang di-mount, threshold compaction, delegasi ke model murah. Yang perlu ditunggu: `recallable-compaction` yang menyelesaikan cache-miss berulang.

**Untuk memaksimalkannya**: jangan tambah fitur. **Kurangi** — tool lebih sedikit, prompt lebih stabil, konteks tumbuh lebih lambat. Harness bagus itu tentang apa yang **tidak** dilakukan.

---

## Sumber

Semua rujukan ke `new/M1`–`M4`, `new/D1`–`D12`, `new/R1`, `new/SINTESIS`, dan verifikasi kode di `new/D12`.
