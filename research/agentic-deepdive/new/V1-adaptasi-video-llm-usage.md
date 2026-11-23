# V1 — Empat Video, dan Apa yang Harus Diubah di DSH

> Sumber: `scroll-learn-anything-test/transcripts/technology/llm-usage/` (4 transkrip, 44.967 kata)
> Karpathy · Boris Cherny · Daisy Hollman (Anthropic) · Lamis Mukta (Anthropic)
> Ditulis untuk **seluruh harness DSH**, bukan hanya orkestrasi.
> Tanggal: 8 November 2026.

---

## 0. Ringkasan ADHD: empat orang, empat pelajaran

| Sumber | Siapa | Pelajaran inti dalam satu kalimat |
|---|---|---|
| **Karpathy** | Andrej Karpathy | Context window itu **memori kerja yang mahal** — buang yang tidak perlu, mulai chat baru saat ganti topik. |
| **Cherny** | pembuat Claude Code | Beri **konteks** sebanyak mungkin, dan **jalankan banyak agen paralel** di worktree terpisah. |
| **Hollman** | Anthropic, arsitek plugin | **Jangan bayar yang tidak dipakai** — pilih abstraksi yang nol biaya konteks sampai dibutuhkan. |
| **Mukta** | Anthropic, sistem memori | Agen **tidak bisa** mengurus memori sendiri saat sibuk bekerja — butuh proses **di luar sesi** (dreaming). |

**Yang paling penting untuk kita:** Hollman. Satu prinsipnya langsung menampar DSH.

---

## 1. Hollman — hierarki abstraksi (paling berdampak)

### 1.1 Inti bicaranya

`[READ]` Transkrip `youtube-shZgedW15vg`, menit 42:00–47:40:

> *"Subagents are relatively similar to skills... skills are **in context**, subagents are **out of context**."*
>
> *"Hooks are my favorite abstraction... because hooks **do scale**."*
>
> *"The kinds of abstractions we want to build are the abstractions that **don't put anything at all into the context window** unless you determine it is relevant."*

### 1.2 Hierarki biaya konteks

| Abstraksi | Biaya konteks | Skala? |
|---|---|---|
| **Tool** | schema selalu dimuat | ❌ 20 MCP × 15 tool = penuh |
| **Skill** | deskripsi selalu dimuat, isi saat dipanggil | ⚠️ 100.000 skill = penuh |
| **Subagent** | deskripsi dimuat, kerja di konteks terpisah | ✅ lebih baik |
| **Hook** | **nol** sampai dipicu | ✅✅ terbaik |

Kutipan kunci `[READ]` menit 45:36:
> *"If you have 10 JavaScript skills and you're working on a Rust codebase, you still pay for those 10 short prompts... [with hooks] you pay for running the script that immediately sees you're not writing JavaScript and then goes away."*

Dan tentang `CLAUDE.md` `[READ]` menit 47:09:
> *"It is the **worst** at 'don't pay for what you don't use'."*

### 1.3 ⚠️ Ini yang harus diubah di DSH

`[READ]` Saya ukur DSH. **Katalog skill masuk sebagai `user/message`, bukan system prompt:**

```
Event: user/message
"<system-reminder>
A skill is a reusable set of task-specific instructions.
The following skills are available in this session:
<available_skills>..."
```

**Ukuran nyata** `[READ]`:

| Metrik | Nilai |
|---|---|
| Sesi yang punya katalog skill | **882** |
| Total kemunculan | **2.030** |
| Rata-rata per sesi | 2,3 |
| Ukuran rata-rata | 2.393 char (~598 token) |
| Ukuran maksimum | 6.992 char (~1.748 token) |
| **Total** | **~560.135 token** |

*(Angka pertama saya 936 — salah hitung, hanya menghitung `user/message` pertama. Total sebenarnya 2.030.)*

**Masalahnya tiga:**

| # | Masalah | Konsekuensi |
|---|---|---|
| 1 | 21 skill × deskripsi = ~598 token **setiap sesi** | dibayar meski tidak dipakai |
| 2 | Masuk sebagai **user message** | tidak bisa di-cache sebagai prefix stabil |
| 3 | Diulang 2.030× | **560k token kumulatif** |

`[COMPUTED]` Kalau 598 token itu bagian prefix stabil dengan cache hit (95,8%):
598 × 2.030 × 0,958 × $0,003/1M ≈ **$0,0035** — murah.
Tapi kalau kena miss: 598 × 2.030 × 0,042 × $0,15/1M ≈ **$0,0076**.

**Kesimpulan: bukan soal uang.** Soal **prinsip** — Hollman bilang ini kelas abstraksi yang salah untuk skala besar. Dan kita sudah punya 21 skill, tumbuh terus.

### 1.4 Rekomendasi konkret

| Aksi | Dasar | Kesulitan |
|---|---|---|
| Pindahkan katalog skill ke **system prompt** (prefix stabil) | `T_S1_prefix` | sedang |
| Atau: **hapus skill yang jarang dipakai** dari katalog | Hollman | mudah |
| Atau: **skill index** — hanya nama, deskripsi saat diminta | Hollman "skill search tool" | sulit |

**Catatan:** Hollman menyebut Anthropic sendiri sedang mengerjakan *"skill search tool"*
tapi mengakui sulit: *"it requires the model to know what it doesn't know"*.

---

## 2. Tool schema: DSH sudah kena masalah yang Hollman sebut

`[READ]` Hollman menit 36:43:
> *"If you have 20 MCP servers and they each have 15 tools, that ends up with a context window that's mostly full of tool descriptions and you have very little room to work."*

`[READ]` DSH: **44 tool, 35.683 char ≈ 8.920 token** di prefix.

Tapi `O1` §5.3 sudah membuktikan **32 dari 33 dipakai**. Jadi memangkas bukan jawabannya.

**Yang menarik dari Hollman:** dia menyarankan **tool search** — bukan memangkas.

> *"Tool search: the model is much more likely to know what it can't do."*

| Pendekatan | Status di DSH |
|---|---|
| Pangkas tool | ❌ terbantah (`O1`) |
| **Tool search / lazy schema** | `[GAP]` tidak ada |
| `ToolRestriction` per profil | ✅ ada |

**Rekomendasi:** `ToolRestriction` per profil (misal profil riset tanpa `puppeteer`).
Itu cara termurah menerapkan prinsip Hollman **tanpa** kehilangan kemampuan.

---

## 3. Karpathy — context sebagai memori kerja mahal

### 3.1 Inti

`[READ]` menit 09:12–10:13:

> *"Anytime you are switching topic I encourage you to **always start a new chat**... these tokens in this window are **expensive**."*
>
> Dua alasan: (1) **distracting** — menurunkan akurasi, (2) **slower** — sampling lebih mahal.

### 3.2 Ini **membenarkan** temuan kita

| Karpathy | Bukti kita |
|---|---|
| token di konteks itu mahal | `P1`: $7,88 / 920 jt token cache |
| konteks mengganggu akurasi | `M1`: context rot |
| mulai baru saat ganti topik | `D13` §3.4: goal **disarm** saat resume |
| jangan overload | `H1` S2: konteks tumbuh lambat |

**Yang baru dari Karpathy:** dia menyebut **dua** biaya — uang **dan** akurasi.
`M1` kita fokus ke akurasi; `P1` fokus ke uang. Karpathy menyatukan keduanya.

### 3.3 Yang perlu ditambahkan ke DSH

| Ide | Status | Aksi |
|---|---|---|
| Sesi baru saat ganti topik | `[GAP]` tidak ada mekanisme | Pertimbangkan saran di `/new` |
| Peringatan konteks besar | `[GAP]` | `session-stats` bisa dipakai |

**Catatan jujur:** ini **anjuran manusia**, bukan otomatisasi. DSH tidak bisa tahu kapan Anda ganti topik.

---

## 4. Cherny — konteks berlapis dan paralelisme

### 4.1 Yang dia ajarkan

`[READ]`:

| Menit | Isi |
|---|---|
| 12:22 | `CLAUDE.md` di root — otomatis dibaca tiap sesi |
| 12:54 | *"keep it pretty short cuz if it gets too long, it's just going to use up a bunch of context"* |
| 14:25 | nested `CLAUDE.md` dibaca saat bekerja di direktori itu |
| 19:06 | `#` untuk menyimpan memori |
| 22:47 | *"run a bunch of Claudes in parallel... Git worktrees"* |

### 4.2 Perbandingan dengan DSH

| Cherny | DSH | Status |
|---|---|---|
| `CLAUDE.md` root | `AGENTS.md` | ✅ setara |
| nested `CLAUDE.md` | `[GAP]` — belum jelas | perlu dicek |
| `#` simpan memori | `[GAP]` | tidak ada |
| worktree paralel | `[GAP]` | tidak ada |
| **"keep it short"** | `AGENTS.md` global **6,2 KB** | ⚠️ perlu ditimbang |

### 4.3 ⚠️ Temuan: `AGENTS.md` global **14,4 KB**

`[READ]` Ukuran nyata:

| Berkas | Ukuran | ~Token |
|---|---|---|
| `~/.dsh/AGENTS.md` (global) | **14.360 byte** | ~3.590 |
| `AGENTS.md` proyek | 2.633 byte | ~658 |
| **Total** | **16.993 byte** | **~4.250** |

Dikirim **setiap sesi**, setiap turn.

*(Saya awalnya menulis 6,2 KB — itu salah baca. Ukuran sebenarnya 2,3× lipat.)*

Cherny eksplisit: *"keep it pretty short"*. Hollman: `CLAUDE.md` adalah abstraksi
**terburuk** untuk "jangan bayar yang tidak dipakai".

**Tapi ada pembeda penting:** `AGENTS.md` masuk sebagai **prefix stabil** di DSH,
jadi ter-cache. Biayanya kecil.

**Yang perlu dicek:** apakah semua isinya masih relevan? Bagian Figma/Google Docs
mungkin jarang dipakai tapi selalu dibayar.

---

## 5. Mukta — memori di luar sesi (paling visioner)

### 5.1 Masalah yang dia identifikasi

`[READ]` menit 15:30–16:30:

> *"You're asking an agent to complete a task, but at the same time, you're also asking it to invest in memory curation... it's just a very difficult optimization problem."*
>
> *"Agents only have the context of what's going on in their session. They just won't see patterns that happen **across sessions**."*

### 5.2 Ini persis masalah kita

`[READ]` Dari `P1` §4: **190 panggilan identik** di sesi `b8ab8a8e`.

Agen **tidak bisa** melihat bahwa ia mengulang, karena tiap kali ia melihat error "baru".

Dan `[READ]` `O1` §9: **691 panggilan sia-sia di 68 sesi berbeda**.

**Ini bukan bug satu sesi — ini pola lintas sesi yang tidak terlihat oleh agen mana pun.**

### 5.3 Solusi Mukta: *dreaming*

`[READ]` menit 18:00–19:30:

> *"Dreaming is a process that runs in **batch and asynchronously** with its own allocated resources to ensure memories are effective and up to date... it takes an existing memory store, takes a bunch of sessions or transcripts, and gives these to an agent which reviews all transcripts, looks at the memory store, and starts to identify patterns."*

**Analogi yang dia pakai:** sekolah. Siswa (agen) mengerjakan tugas; guru (dreaming)
melihat semua pekerjaan dan menemukan pola yang tidak terlihat satu siswa.

Contoh nyata yang dia sebut `[READ]` menit 21:00:
> *"You might notice that something in the tool calls keeps failing."*

### 5.4 ⚠️ Ini persis yang kita lakukan secara manual

`[READ]` Sesi ini: saya membaca 1.308 sesi, menemukan 190 pengulangan, 691 sia-sia,
26,1% kegagalan karena policy.

**Itu dreaming. Tapi saya melakukannya sekali, manual, dalam satu sesi.**

| Mukta | Kita |
|---|---|
| Dreaming otomatis, batch | ❌ manual, sekali |
| Punya alokasi resource sendiri | ❌ memakai sesi interaktif |
| Output: memory store baru | ⚠️ output: dokumen `O1`/`O2` |
| Berjalan berkala | ❌ tidak |

### 5.5 Prinsip produksi dari Mukta

`[READ]` Ini yang paling praktis — dia sebut empat prinsip:

| Prinsip | Isi | Sudah ada di DSH? |
|---|---|---|
| **Versioning** | simpan versi, bisa rollback, catat sesi asal | ✅ `D6` — immutable generations |
| **Concurrency** | hash sebelum & sesudah draft; kalau beda, tolak | ⚠️ `session-checkpoint-policy` ada, tapi bukan ini |
| **Permissions** | org-wide read-only; scratchpad agen write | ❌ `[GAP]` |
| **Portability** | API bersih, bisa diakses lintas produk | ⚠️ file markdown, oke |

**Yang paling menarik untuk DSH:** **concurrency via hashing**.

`[READ]` `P_state_bocor` di `O1`: 57.026 entri `writes`, 642 unik, duplikasi 89×.

**Mukta memberi nama untuk masalah itu:** tidak ada concurrency control saat merge.
Dan solusinya sudah dia sebut: **hash sebelum dan sesudah**.

---

## 6. Yang **membatalkan** atau **mengoreksi** pengetahuan kita

Ini bagian yang paling penting — mana yang harus diubah.

### 6.1 ❌ "Tool schema harus dipangkas"

| | |
|---|---|
| Keyakinan lama | 44 tool terlalu banyak, pangkas |
| Koreksi | `O1` sudah membantah: 32/33 dipakai |
| **Tambah dari Hollman** | Masalahnya bukan jumlah, tapi **selalu dimuat**. Solusinya **tool search**, bukan pemangkasan |

**Perubahan:** dari "pangkas" → "buat lazy/searchable".

### 6.2 ✅ "Kebijakan harus diketahui model" (S4b) — diperkuat

Hollman tidak membahas ini, tapi **Mukta** menyentuhnya:
> *"You have to have a lot of guardrails in place."*

Dan guardrail yang **tidak diketahui** akan dilanggar. Ini memperkuat `S4b`.

### 6.3 ⚠️ "Cache adalah segalanya" — perlu nuansa

Karpathy menyebut biaya konteks **bukan hanya uang**, tapi juga **akurasi**.

| Sudut | Fokus |
|---|---|
| `P1` (kita) | uang: 94,5% hemat dari cache |
| Karpathy | akurasi: konteks mengganggu |
| Hollman | skala: abstraksi yang tidak bayar |

**Koreksi:** optimasi kita terlalu fokus **biaya**, kurang fokus **akurasi**.
`M1` sudah bahas context rot, tapi `P1`/`O1`/`O2` semuanya soal uang.

### 6.4 ✅ "Butuh deteksi stagnasi" — diperkuat Mukta

Kita menyimpulkan ini dari MAST dan log. Mukta menjelaskan **kenapa**:
agen **tidak bisa** melihat pola lintas sesi. Jadi deteksi harus **di luar sesi**.

**Implikasi baru:** guard anti-pengulangan (`R_P0_guard`) yang kita rencanakan adalah
**deteksi dalam sesi**. Mukta bilang itu **tidak cukup** — perlu juga lintas sesi.

### 6.5 ❌ "Model murah untuk subagent" — perlu bukti

`R1` bilang mahal memutuskan, murah mengerjakan. `X2` menemukan anak pakai **model premium**.

`AGENTS.md` bilang `deepseek` untuk eksekusi.

**Tapi tidak ada satu pun video ini yang membahas routing model.** Jadi klaim `R1`
**tidak dikonfirmasi maupun dibantah** oleh keempat sumber ini. `[GAP]` tetap.

---

## 7. Rangkuman: apa yang harus diubah di DSH

Diurutkan dari yang paling berdampak.

| # | Perubahan | Dasar | Dampak | Kesulitan |
|---|---|---|---|---|
| **1** | **Dreaming otomatis** — proses batch yang membaca semua sesi | Mukta | **besar** | sedang |
| **2** | Katalog skill → prefix stabil, atau skill search | Hollman | sedang | sedang |
| **3** | `ToolRestriction` per profil | Hollman + `O1` | kecil | **mudah** |
| **4** | Concurrency hash saat merge state | Mukta | sedang (bug) | mudah |
| **5** | Trim `AGENTS.md` — buang bagian jarang dipakai | Cherny | kecil | mudah |
| **6** | Peringatan konteks besar / saran sesi baru | Karpathy | kecil | mudah |

### 7.1 Yang **tidak** berubah

| Keyakinan | Status |
|---|---|
| Oracle deterministik | ✅ tidak tersentuh |
| Maker/checker split | ✅ Mukta mendukung (butuh reviewer berbeda) |
| Cache prefix stabil | ✅ diperkuat (Hollman: "jangan bayar yang tak dipakai") |
| Deteksi stagnasi | ✅ diperkuat (Mukta: agen tak bisa lihat lintas sesi) |
| Pangkas tool | ❌ tetap terbantah |

---

## 8. Yang paling berharga: **dreaming**

Kalau hanya boleh ambil **satu** hal dari keempat video, ambil ini.

### 8.1 Kenapa

Kita sudah **melakukan** dreaming secara manual di sesi ini:

| Yang saya lakukan | Itu dreaming |
|---|---|
| Baca 1.308 sesi | ✅ |
| Temukan 190 pengulangan | ✅ |
| Temukan 26,1% gagal karena policy | ✅ |
| Temukan model anak premium | ✅ |
| Tulis `O1`, `O2`, `P1` | ✅ output memory store |

**Tapi sekali, manual, dan hasilnya dokumen statis.**

### 8.2 Kalau diotomatiskan

```
┌─────────────────────────────────────────┐
│  DREAMING (batch, mingguan)             │
│                                         │
│  Input : semua session log              │
│  Proses: agen khusus, resource sendiri  │
│  Output: memory store baru              │
│          - pola kegagalan berulang      │
│          - tool yang sering gagal       │
│          - aturan yang dilanggar        │
│                                         │
│  Efek  : sesi berikutnya lebih pintar   │
└─────────────────────────────────────────┘
```

**Yang bisa dideteksi otomatis:**

| Pola | Sudah kita temukan manual |
|---|---|
| Error identik berulang | ✅ 691 panggilan |
| Tool dengan gagal tinggi | ✅ `update_goal` 88% |
| Policy dilanggar berulang | ✅ 26,1% |
| Model mahal untuk tugas murah | ✅ 45% biaya anak |

**Semua itu bisa jadi laporan otomatis.**

### 8.3 Rancangan minimum

| Komponen | Isi |
|---|---|
| Trigger | manual atau cron mingguan |
| Input | `~/.dsh/sessions/**` |
| Agen | model murah (cukup analisis pola) |
| Output | `memory/DREAMING-<tanggal>.md` |
| Isi | 5 pola teratas + rekomendasi |

**Skrip dasar sudah ada:** `raw/measure/hitung-biaya.py`, `nilai-tool.py`.
Tinggal dibungkus jadi laporan terjadwal.

---

## 9. Batas dokumen ini

| Batas | Penjelasan |
|---|---|
| **Transkrip ASR** | Ada salah dengar (`sloop` = `/loop`, `quad` = Claude). Saya baca konteksnya |
| **Empat video, bukan studi** | Ini pengalaman praktisi, bukan eksperimen terkontrol |
| **Tidak semua klaim diverifikasi** | Angka "10–40% lebih mahal untuk auto mode" tidak bisa saya cek |
| **Satu mesin** | Semua angka DSH dari mesin ini |
| **Bukan pembanding setara** | Karpathy bicara ChatGPT, Cherny Claude Code — bukan DSH |

---

## 10. Sumber

| Berkas | Sumber | Kata |
|---|---|---|
| `x-2118982706143080865-how-i-use-llms.md` | Karpathy (re-upload) | 23.540 |
| `youtube-jsoKH4Pvld0-boris-cherny-claude-code-workshop.md` | Boris Cherny | 5.716 |
| `youtube-shZgedW15vg-anthropic-claude-code-at-scale.md` | Daisy Hollman, Anthropic | 10.290 |
| `youtube-tTcxVv8HHNw-lamis-mukta-learning-while-you-sleep.md` | Lamis Mukta, Anthropic | 5.421 |

**Silang dengan korpus kita:** `H1`, `D5`, `D13`, `M1`, `M3`, `P1`, `O1`, `O2`, `S2`, `X2`.
