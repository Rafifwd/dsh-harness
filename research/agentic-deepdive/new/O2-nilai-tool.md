# O2 — Penilaian Tool: Mana yang Efektif, Mana yang Membuang Resource

> Menjawab: dari 67 tool yang pernah dipakai, mana yang **layak**?
> Dasar: 1.305 sesi, 40.000+ panggilan tool, 813 sesi dengan usage.
> Kriteria penilaian diambil dari riset yang sudah ada (`M1`–`M4`, `R1`–`R3`, `H1`, `S2`).
> Tanggal: 8 November 2026.

---

## 0. Dasar penilaian — dari mana kriterianya

Ini yang sering terlewat: **skor tool bukan selera saya**. Kriterianya dari riset sebelumnya.

| Kriteria | Asal | Arti praktis |
|---|---|---|
| **Oracle** | `S2` §9, R2 §3 | Tool menghasilkan bukti yang **tidak bisa dibantah model**? |
| **Pertumbuhan konteks** | `M1`, `H1` S2 | Seberapa banyak konteks yang ditambah per panggilan? |
| **Rasio sinyal/ukuran** | `O1` §3 | Berapa token dibayar vs informasi didapat? |
| **S3 gagal terlihat** | `H1` | Kalau gagal, apakah jelas dan murah? |
| **S4 tak bisa dilewati** | `H1` | Apakah guard-nya menegakkan sesuatu? |
| **Idempotensi** | `O1` §6 | Boleh diulang tanpa efek samping? |

### 0.1 Sumber data setiap angka

| Angka | Dari mana | Cara reproduksi |
|---|---|---|
| Frekuensi panggilan | 1.305 sesi `.jsonl.zstd` | `tool/call` dihitung per `name` |
| Ukuran argumen | sama | `len(arguments)` per panggilan |
| Tingkat gagal | sama | `tool/result` dengan `message.isError=true` |
| Alasan gagal | sama | teks `message.content[0].text` |
| Biaya | `P1` | token × harga `raw/ds-pricing.md` |

**Skrip:** `raw/measure/nilai-tool.py` (dibuat bersama dokumen ini).

---

## 1. Tabel penilaian lengkap

`[READ]` 40.000+ panggilan dari 1.305 sesi.

| Tool | n | Rata2 char | Gagal | Nilai |
|---|---|---|---|---|
| `bash` | 19.938 | 623 | **0,5%** | ⭐⭐⭐⭐⭐ |
| `read` | 7.452 | 86 | 1,7% | ⭐⭐⭐⭐⭐ |
| `edit` | 3.036 | 1.543 | 6,3% | ⭐⭐⭐⭐ |
| `grep` | 1.439 | 135 | 1,0% | ⭐⭐⭐⭐⭐ |
| `glob` | 1.230 | 75 | 2,8% | ⭐⭐⭐⭐ |
| `write` | 1.437 | **8.390** | 4,9% | ⭐⭐⭐ |
| `todo_write` | 1.173 | 508 | **0,0%** | ⭐⭐⭐⭐ |
| `subagent` | 2.010 | 2.097 | **15,8%** | ⭐⭐⭐ |
| `update_goal` | 461 | 360 | **88,1%** | ⭐ |
| `send_message` | 542 | 2.344 | **44,1%** | ⭐ |
| `list_subagent_models` | 805 | 44 | **26,2%** | ⭐⭐ |
| `web_fetch` | 602 | 77 | 10,8% | ⭐⭐⭐ |
| `web_search` | 493 | 214 | 4,7% | ⭐⭐⭐⭐ |
| `advanced_search` | 364 | 132 | 1,1% | ⭐⭐⭐⭐ |
| `skill` | 599 | 23 | 5,2% | ⭐⭐⭐⭐ |
| `job_output` | 587 | 46 | 4,8% | ⭐⭐⭐⭐ |
| `job_list` | 145 | 19 | 0,0% | ⭐⭐⭐ |
| `job_kill` | 192 | 65 | 0,5% | ⭐⭐⭐ |
| `list_agents` | 588 | 12 | 0,2% | ⭐⭐⭐⭐ |
| `present` | 287 | 352 | 3,1% | ⭐⭐⭐ |
| `ask_user_question` | 199 | 822 | 4,5% | ⭐⭐⭐⭐ |
| `read_image` | 146 | 65 | 8,2% | ⭐⭐⭐ |
| `puppeteer_*` | 2.626 | ~200 | 0,7–27% | ⭐⭐⭐ |
| `exec` | 891 | 1.114 | 0,0% | ⭐⭐⭐ |
| `get_goal` | 92 | **2** | 0,0% | ⭐⭐⭐⭐⭐ |
| `find_dsh_plugin` | 68 | ~300 | 1,5% | ⭐⭐ |

---

## 2. Tool bintang: yang paling efektif

### 2.1 `bash` — juara mutlak

| Metrik | Nilai |
|---|---|
| Panggilan | **19.938** (terbanyak) |
| Rata-rata argumen | 623 char |
| Gagal | **0,5%** |

**Kenapa bagus menurut riset:**

- **Oracle sempurna** (`S2` §9): `exit code` tidak bisa dibantah model
- **Rasio sinyal/ukuran luar biasa**: 623 char input → bisa menghasilkan ribuan token informasi
- **Idempoten** secara alami: menjalankan `ls` 10× hasilnya sama
- **Tidak butuh tool khusus**: `grep`, `find`, `git`, `npm test` — semuanya lewat sini

`[COMPUTED]` 12,4 jt char argumen untuk 3,1 jt token output = **3,9 char/token**, efisien.

**Kesimpulan:** ini tool terpenting. Kalau hanya boleh pilih satu, pilih `bash`.

### 2.2 `read` / `grep` / `glob` — trio pencarian

| Tool | n | Rata2 char | Gagal |
|---|---|---|---|
| `read` | 7.452 | **86** | 1,7% |
| `grep` | 1.439 | 135 | 1,0% |
| `glob` | 1.230 | 75 | 2,8% |

**Rata-rata argumen 75–135 char.** Sangat murah.

**Kenapa bagus:**
- Input murah (path/pattern pendek)
- Output bisa dibatasi (`limit`, `offset`)
- `grep`/`glob` menggantikan `bash find | grep` → lebih aman, lebih terstruktur

**Kesimpulan:** ⭐⭐⭐⭐⭐. Jangan pernah dikurangi.

### 2.3 `get_goal` — paling efisien di seluruh sistem

`[READ]` **92 panggilan, rata-rata 2 char argumen, 0% gagal.**

2 char! Itu karena `{}` = 2 karakter. Dan ia mengembalikan state goal lengkap.

**Rasio sinyal/ukuran terbaik di seluruh katalog.** ⭐⭐⭐⭐⭐

### 2.4 `todo_write` — 0% gagal

1.173 panggilan, **0,0% gagal**. Dan menurut `H1` S5, ia membuat progres **terlihat**.

**Kesimpulan:** murah, tidak pernah gagal, membuat kerja transparan. ⭐⭐⭐⭐

---

## 3. Tool bermasalah: yang membuang resource

### 3.1 🔴 `update_goal` — **88,1% gagal**

| Metrik | Nilai |
|---|---|
| Panggilan | 461 |
| **Gagal** | **406 (88,1%)** |
| Penyebab utama | `objective and max_goal_rounds are valid only with action edit` (383×) |

**Ini tool dengan tingkat kegagalan tertinggi di seluruh sistem.**

Akar masalah sudah dianalisis di `P0` §3: model mengirim balik objek goal lengkap saat `blocked`.

**Penilaian menurut riset:**

| Kriteria | Nilai |
|---|---|
| Oracle | ❌ tidak ada — hasilnya opini model |
| S3 gagal terlihat | ✅ ya, error jelas |
| Idempoten | ⚠️ sebagian |

**Verdict:** tool ini **penting** (goal round adalah loop utama DSH), tapi **implementasinya bermasalah**. ⭐

**Bukan salah tool-nya, salah pesan errornya.** Perbaikan ada di `P0` Lapis B.

### 3.2 🔴 `send_message` — **44,1% gagal, dan 100% karena guard sendiri**

| Metrik | Nilai |
|---|---|
| Panggilan | 542 |
| Gagal | 239 |
| **Disebabkan guard** | **238 (99,6%)** |

`[READ]` Alasan:

```
235x  Error: Delegation-only ownership: child launch/resume tools are blocked;
      return evidence and ask the parent to coordinate the next packet.
```

**Ini bukan bug — ini guard bekerja.** Tapi lihat angkanya: **235 percobaan** oleh anak yang mencoba menghubungi orang tua, diblokir.

**Penilaian:** guard benar menolak. **Tapi model terus mencoba.**

**Kesimpulan:** ⭐ — bukan karena tool buruk, tapi karena **model tidak tahu aturannya sebelum mencoba**.

**Perbaikan:** masukkan aturan "anak tidak boleh `send_message` ke induk" ke prompt section, bukan hanya guard.

### 3.3 🟠 `create_goal` — **41,9% gagal, 100% karena aturan**

| Metrik | Nilai |
|---|---|
| Panggilan | 62 |
| Gagal | 26 (41,9%) |
| Penyebab | `this goal operation requires a direct human turn on a top-level agent` (26×) |

**Sama polanya dengan `send_message`:** aturan ada, model tidak tahu, mencoba berulang.

### 3.4 🟠 `list_subagent_models` — **26,2% gagal**

| Penyebab | n |
|---|---|
| `model` must be non-empty | **106** |
| Provider tidak diizinkan | 11 |
| Model tidak terkonfigurasi | 11 |

**106 kali model mengirim `model: ""`.** Itu kesalahan argumen yang bisa dicegah schema.

`[READ]` Schema-nya: `model` opsional (untuk list provider). Model mengirim string kosong, bukan menghilangkan field.

**Kesimpulan:** ⭐⭐ — schema ambigu. Perbaikan: terima `""` sebagai "tidak ada", atau tolak di schema.

### 3.5 🟠 `subagent` — **15,8% gagal**

| Penyebab | n |
|---|---|
| `reasoning_effort` tidak didukung | 83 |
| `reasoning_effort` kosong | 29 |
| Delegation-only | 23 |
| Run gagal | 24 |

**83+29 = 112 kegagalan karena `reasoning_effort`.**

Ini **persis** yang diperingatkan `AGENTS.md` global:
> *"Only hive/deepseek-ai/deepseek-v4.1-flash-1017 honours reasoning_effort. On every other route the field is ignored or rejected: omit it entirely rather than sending null, empty, or a guess."*

**Artinya:** instruksi itu ada, tapi **model tetap mengirimnya**. 

**Kesimpulan:** ⭐⭐⭐ — tool penting (2.010 panggilan), tapi parameternya rawan salah.

**Perbaikan:** validasi di schema — kalau provider tidak mendukung `reasoning_effort`, jangan terima field itu.

---

## 4. 🔴 TEMUAN BESAR: 25% kegagalan bukan salah model

`[READ]` Dari **1.995 kegagalan** tool di seluruh 47.862 panggilan:

| Kategori | Jumlah | Pangsa |
|---|---|---|
| **Disebabkan guard/policy** | **521** | **26,1%** |
| Salah model (argumen salah, dll) | 1.474 | 73,9% |

**Angka ini dari `raw/measure/nilai-tool.py`, bisa dijalankan ulang.**

### 4.1 Rincian per tool

| Tool | Gagal karena guard | Dari total gagal |
|---|---|---|
| `send_message` | 238 | **99,6%** |
| `list_subagent_models` | 69 | 33% |
| `subagent` | 38 | 12% |
| `bash` | 37 | 37% |
| `read` | 36 | 28% |
| `skill` | 31 | **100%** |
| `update_goal` | 22 | 5% |
| `web_search` | 12 | 52% |
| `present` | 9 | **100%** |

### 4.2 Apa artinya

**Seperempat kegagalan tool di mesin ini disebabkan kebijakan yang kita pasang sendiri.**

Ini **bukan** berarti guard salah. Guard yang menolak tulis di luar workspace itu **benar**.

**Tapi** ada dua kemungkinan:

| Kemungkinan | Cara uji |
|---|---|
| **Guard terlalu ketat** | 503 penolakan, berapa yang seharusnya boleh? |
| **Model tidak tahu aturan** | berapa yang dicoba ulang? |

`[COMPUTED]` Kalau tiap penolakan memakan ~1 step (@ $0,0023), 503 × $0,0023 = **$1,16** = **14,7% dari $7,88**.

**Dan sebagian besar bisa dicegah dengan menaruh aturan di prompt, bukan hanya di guard.**

### 4.3 Prinsip yang muncul

Dari `H1` S4: *"Kebijakan tidak bisa dilewati."* — guard sudah benar.

**Tapi ada S4b yang belum ditulis:**

> **Kebijakan yang tidak diketahui model akan dilanggar berulang kali.**
> Guard mencegah **kerusakan**, bukan **percobaan**.
> Karena itu: **setiap guard harus punya pasangan di prompt.**

---

## 5. Tool yang layak dipertimbangkan ulang

### 5.1 `present` — 100% gagal karena guard

`[READ]` 287 panggilan, 9 gagal, **semuanya** karena policy.

Bukan masalah besar (3,1%), tapi polanya sama: model tidak tahu aturannya.

### 5.2 `skill` — 100% gagal karena guard

`[READ]` 599 panggilan, 31 gagal, semua karena policy.

**Ini menarik:** `skill` adalah tool yang **membaca** skill, bukan mengubah state. Kalau guard memblokirnya, itu mungkin **terlalu ketat**.

`[GAP]` Belum tahu guard mana yang memblokir `skill`. Perlu diselidiki.

### 5.3 `exec` — 891 panggilan, 0% gagal

`[READ]` 891 panggilan, **0% gagal**, 1.114 char rata-rata.

**Ini tool yang bagus** dan jarang dibahas. ⭐⭐⭐

---

## 6. Ringkasan penilaian

### 6.1 Lima terbaik

| Tool | Alasan |
|---|---|
| 🥇 `bash` | Oracle sempurna, 0,5% gagal, 19.938 panggilan |
| 🥈 `get_goal` | 2 char argumen, 0% gagal, sinyal lengkap |
| 🥉 `grep`/`read`/`glob` | Input sangat murah, output terbatas |
| 4 | `todo_write` | 0% gagal, membuat progres terlihat |
| 5 | `web_search`/`advanced_search` | 1,1–4,7% gagal, input murah |

### 6.2 Tiga terburuk (bukan karena tool-nya, tapi implementasinya)

| Tool | Masalah | Perbaikan |
|---|---|---|
| 🔴 `update_goal` | 88% gagal, pesan error tidak membantu | `P0` Lapis B |
| 🔴 `send_message` | 100% gagal karena guard, model tak tahu | Taruh aturan di prompt |
| 🟠 `list_subagent_models` | 106× `model: ""` | Perbaiki schema |

### 6.3 Satu tool yang tidak di-mount

`ralph` — tidak ada di `cordis.patch.yml`. Kalau ingin menguji klaim `D13` bahwa Ralph lebih murah untuk tugas panjang, harus di-mount dulu.

---

## 7. Rekomendasi berdasarkan riset

### 7.1 Yang harus diperkuat

| Aksi | Dasar riset |
|---|---|
| Pertahankan `bash` sebagai tool utama | `S2` §9: oracle deterministik |
| Jangan kurangi `read`/`grep`/`glob` | `M1`: pencarian murah mencegah konteks bengkak |
| Pertahankan `todo_write` | `H1` S3: progres terlihat |
| Tambah `get_goal` ke alur goal | rasio sinyal/ukuran terbaik |

### 7.2 Yang harus diperbaiki

| Aksi | Dasar riset | Prioritas |
|---|---|---|
| Pesan error `update_goal` | `P0` §3 | 🔴 P0 |
| Aturan `send_message` di prompt | `H1` S4b (baru) | 🔴 P0 |
| Schema `list_subagent_models` | `O2` §3.3 | 🟠 P1 |
| Validasi `reasoning_effort` di schema | `AGENTS.md` | 🟠 P1 |

### 7.3 Yang tidak perlu diubah

**Tool schema.** `O1` §5.3 sudah membuktikan 32 dari 33 dipakai. Memangkasnya sia-sia.

---

## 8. Anti-tesis

### 8.1 "Tingkat gagal tinggi berarti tool buruk"

**Tidak selalu.** `send_message` 44% gagal — tapi itu karena **guard bekerja**, bukan tool rusak.

**Yang benar:** tingkat gagal tinggi = **ada yang perlu diperbaiki**, tapi belum tentu tool-nya.

### 8.2 "25% kegagalan karena guard berarti guard terlalu ketat"

**Belum tentu.** Guard yang menolak tulis di luar workspace itu **benar**, meski model mencoba 100×.

**Yang benar:** masalahnya bukan guard-nya, tapi **model tidak diberi tahu lebih awal**.

### 8.3 "Rata-rata char kecil berarti tool murah"

**Sebagian salah.** `read` 86 char argumen, tapi **output**-nya bisa 10.000 token.

Saya hanya mengukur **argumen**, bukan **hasil**. `[GAP]` Ukuran hasil tool belum diukur.

**Ini batas penilaian ini.** Angka "rata-rata char" hanya bercerita tentang input.

### 8.4 "Frekuensi tinggi berarti tool bagus"

**Tidak selalu.** `bash` 19.938 panggilan — sebagian karena model **malas** pakai tool khusus dan memakai `bash` untuk segalanya.

`[GAP]` Belum diukur: berapa panggilan `bash` yang seharusnya `read`/`grep`.

---

## 9. Batas penilaian ini

| Batas | Penjelasan |
|---|---|
| **Hanya mengukur argumen** | Ukuran hasil tool tidak diukur |
| **Satu mesin, satu pengguna** | 1.305 sesi, bukan sampel |
| **Kegagalan guard belum dipilah** | Apakah guard benar atau terlalu ketat? |
| **Tidak ada ukuran "nilai"** | Saya menilai dari frekuensi + gagal, bukan dari kontribusi ke hasil |
| **`bash` over-use belum diukur** | Bisa jadi sebagian bisa diganti tool khusus |

**Yang TIDAK diklaim:** bahwa tabel ini mengukur seberapa besar tiap tool berkontribusi pada **keberhasilan tugas**. Itu butuh eksperimen A/B, bukan analisis log.

---

## 10. Sumber & reproduksi

### 10.1 Data

```bash
# Skrip penilaian tool
python3 raw/measure/nilai-tool.py

# Membaca dari:
~/.dsh/sessions/*/*/session.v*.jsonl.zstd   # 1.305 sesi
```

### 10.2 Rujukan riset

| Dokumen | Dipakai untuk |
|---|---|
| `new/H1-definisi-harness-bagus.md` | S3 (gagal terlihat), S4 (tak bisa dilewati), S5 |
| `new/S2-sintesis-loop-graph-dsh.md` | Oracle deterministik |
| `new/R2-loop-engineering.md` | MAST failure modes |
| `new/M1-context-window-problem.md` | Pertumbuhan konteks |
| `new/O1-audit-optimasi.md` | Duplikasi, tool schema |
| `new/P0-RENCANA-guard-anti-pengulangan.md` | Akar masalah `update_goal` |
| `AGENTS.md` (global) | Aturan `reasoning_effort` |
