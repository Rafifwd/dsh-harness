# X1 — Urutan Eksekusi: Dari Temuan ke Perbaikan

> Dependensi diambil dari graph (`G1`), bukan disusun sembarang.
> Baseline terverifikasi: **170/170 tes lulus** (`node plugin-tests/run.mjs`).
> Tanggal: 8 November 2026.

---

## 0. Dasar penyusunan urutan

Urutan ini tidak sembarang. Ada **empat aturan** yang menentukan:

| Aturan | Arti |
|---|---|
| **A1 — Bukti dulu** | Perbaikan yang buktinya keras dikerjakan sebelum yang lembut |
| **A2 — Akar dulu** | Perbaiki penyebab sebelum gejala |
| **A3 — Ukur dulu** | Yang belum terukur tidak boleh ditebak |
| **A4 — Jangan sentuh yang tak terbukti** | Rencana tanpa dukungan data ditunda |

### 0.1 Kenapa ini penting

`[READ]` Dari graph, hanya **enam** rencana/keputusan yang punya prasyarat jelas:

| Rencana | Prasyarat |
|---|---|
| `R_P0_guard` | 8 pendukung, termasuk 2 angka keras |
| `R_P0_lapisB` | Goodhart |
| `R_subgraf_suffix` | S1 + 5-hop |
| `R_graphify_ast` | GraphRAG 3 angka |
| `R_tolak_langgraph` | workflow engine |
| `R_P0_ambang` | — (parameter, bukan rencana) |

**Sisanya belum punya prasyarat** — itu tanda belum siap dieksekusi.

---

## 1. FAKTA BASELINE — jangan diubah tanpa tahu ini

| Fakta | Nilai | Cara cek |
|---|---|---|
| Tes plugin | **170/170 lulus** | `ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs` |
| Plugin terpasang | `~/Projects/dsh-routingV2/` | `ls` |
| Sumber v3 | `v3/plugin/*.mjs` | `ls` |
| Bug pruning ada di **keduanya** | `persistence.mjs:119-120` | `grep -n writes dsh-routingV2/persistence.mjs` |
| `writes` dipakai penegakan | `controller.mjs:507` | baca baris itu |
| Cache break | 2,12% (lulus <3%) | `python3 raw/measure/hitung-biaya.py` |
| Biaya total terukur | $7,88 / 3.363 step | sama |

**Aturan:** setelah tiap fase, jalankan suite. **Kalau turun dari 170, berhenti.**

`[READ]` Filter tes sudah diuji: `node plugin-tests/run.mjs g5-persistence`
menjalankan satu berkas saja. Jadi `run.mjs p0-repeat` akan bekerja setelah
berkas `p0-repeat.test.mjs` ada.

---

## 2. FASE 0 — Ukur yang belum terukur (tanpa risiko)

**Kenapa dulu:** `A3`. Ada dua hal yang menghalangi keputusan, dan keduanya bisa dijawab tanpa menyentuh kode.

| # | Tugas | Kenapa | Estimasi |
|---|---|---|---|
| 0.1 | Pilah 58 "prompt melompat": compaction atau injeksi besar? | menentukan apakah 6% cold-turn bisa diperbaiki | 30 mnt |
| 0.2 | Hitung tool yang **benar-benar** dipakai per profil | konfirmasi `O1` §5.3 | 15 mnt |
| 0.3 | Cek apakah `ralph` bisa di-mount & apa yang berubah | membuka uji Ralph vs Goal | 30 mnt |
| 0.4 | Ukur ukuran **hasil** tool (bukan hanya argumen) | menutup `[GAP]` terbesar di `O2` §8.3 | 45 mnt |

**Risiko: nol.** Semua read-only.

**Output:** 4 jawaban yang mengubah prioritas fase berikutnya.

**Definisi selesai:**
- [ ] Ada jawaban tertulis untuk keempatnya
- [ ] Kalau 0.1 menemukan cold-turn ≠ compaction, itu buka peluang 6%

---

## 3. FASE 1 — Perbaiki akar, bukan gejala

**Kenapa dulu:** `A2`. `R_P0_lapisB` memperbaiki **penyebab**; `R_P0_guard` hanya jaring pengaman.

### 3.1 Kenapa urutan ini, bukan guard dulu

`[READ]` Dari `O2`:

| Masalah | Gagal | Akar |
|---|---|---|
| `update_goal` | 88,1% | pesan error tidak menyebut solusi |
| `send_message` | 99,6% karena guard | aturan tidak di prompt |
| `create_goal` | 41,9% | aturan tidak di prompt |
| `subagent` | 112× | `reasoning_effort` tidak di schema |

**Semuanya akar yang sama:** model tidak tahu aturannya.

Kalau langsung pasang guard, model tetap **mencoba** — cuma sekarang diblokir. Itu **membuang step**, bukan menghemat.

**Urutan yang benar:** beri tahu aturannya dulu → baru pasang guard untuk yang tetap membandel.

### 3.2 Tugas (Direvisi dengan Prinsip Hollman `V1` & Temuan `X2`)

> **Rekonsiliasi `S4b` vs Prinsip Hollman (`V1`):**
> `AGENTS.md` global+proyek sudah mencapai **17 KB (~4.250 token)**. Menumpuk semua aturan panjang ke prompt permanen melanggar *"Don't pay for what you don't use"*.
> **Solusi hibrida:** (a) 1 kalimat batasan di deskripsi tool, (b) **pesan penolakan Guard/Tool yang langsung memberi contoh payload benar saat dilanggar** (*on-demand feedback*, 0 token saat tidak dilanggar).

| # | Tugas | Bukti | Risiko |
|---|---|---|---|
| 1.1 | Perjelas pesan penolakan `send_message` & 1 baris batasan child ownership | `A_send_message` 99,6% gagal policy | rendah |
| 1.2 | Perjelas pesan penolakan `create_goal` (wajib top-level human turn) | `A_create_goal` 41,9% gagal | rendah |
| 1.3 | Validasi/strip `reasoning_effort` pada rute yang tidak mendukung di guard/prompt | 112× gagal di `subagent` | rendah |
| 1.4 | Tangkap `update_goal(action != edit)` yang membawa `objective`/`max_goal_rounds` dengan pesan solusi eksak | 383× gagal (`P0` Lapis B) | rendah |
| 1.5 | Tertibkan default/instruksi rute subagent agar worker memakai model ekonomis (`deepseek-v4.1-flash`/`gemini-3.8-flash`), bukan `gpt-6.1-sol` | `X2`: 45% biaya anak di model premium | rendah |

### 3.3 Verifikasi fase 1

**Cara ukur:** jalankan 20 sesi, hitung ulang tingkat gagal per tool.

```bash
# sebelum
python3 raw/measure/nilai-tool.py > before.txt
# sesudah 20 sesi
python3 raw/measure/nilai-tool.py > after.txt
# bandingkan
```

**Target:** `send_message`, `create_goal`, `subagent` turun >50% gagal.

**Kalau tidak turun:** aturan di prompt tidak dibaca model → naikkan ke fase 2 dengan prioritas.

---

## 4. FASE 2 — Guard anti-pengulangan (`R_P0_guard`)

**Kenapa setelah fase 1:** `A2` + `A1`. Guard adalah jaring untuk **sisa** yang tetap membandel.

### 4.1 Yang sudah diputuskan

| Keputusan | Nilai | Dasar |
|---|---|---|
| Signature | tool + **pesan error**, BUKAN hash argumen | `X_hash_argumen` — model ubah `blocked_reason` tiap kali |
| Ambang | **4** (3 gratis) | `R_P0_ambang` |
| Awal | mode `warn` | false positive belum terukur |
| Cakupan | `update_goal`, `subagent`, `edit` | error deterministik |
| Kecualikan | `read`, `bash`, `web_fetch` | pencarian/tes/jaringan |
| Wajib | catat ke log | `T_S5_log` |

### 4.2 Urutan kerja (dari `P0` §6)

| # | Langkah | Verifikasi |
|---|---|---|
| 2.1 | **Tes MERAH dulu** | `node plugin-tests/run.mjs p0-repeat` → **FAIL** (filter argumen sudah terverifikasi jalan) |
| 2.2 | Implementasi `v3/plugin/repeat-guard.mjs` | tes unit lulus |
| 2.3 | Sambung ke `index.js` | guard dipanggil (log) |
| 2.4 | Mode `warn`, jalankan 1 sesi nyata | catat penolakan |
| 2.5 | Ukur false positive | **<5%** atau jangan naik |
| 2.6 | Naikkan `block` | suite tetap 170+ |

**Gate wajib:** kalau suite turun dari 170, **rollback**.

### 4.3 Tes regresi wajib

`[READ]` Dari sesi `b8ab8a8e` — 4× `update_goal` dengan `blocked_reason`
**berbeda**, error sama → panggilan ke-4 **harus ditolak**.

Kalau tes ini gagal, guard tidak menyelesaikan masalah sebenarnya.

---

## 4b. FASE 2b — Ukur orkestrasi (BARU, dari `X2`)

**Kenapa ada fase ini:** `X2` menemukan orkestrasi = **8,4% panggilan tapi
38,7% kegagalan (6,9× lebih rawan)**, dan model anak ternyata **premium**.

| # | Tugas | Temuan yang ditutup | Estimasi |
|---|---|---|---|
| 2b.1 | Hitung biaya anak **per model** (sudah: 45% di 2 model premium) | ✅ selesai | — |
| 2b.2 | Ukur **hasil berguna per anak** — anak yang hasilnya tidak dipakai | `[GAP]` | 60 mnt |
| 2b.3 | Uji kontrak delegasi `M3` §4 — berapa punya field "Batas"? | `[GAP]` | 30 mnt |
| 2b.4 | Validasi **F1–F4** pada 20 delegasi nyata | `[GAP]` `M3` §7.3 | 90 mnt |
| 2b.5 | Uji: tugas sama, **1 anak premium** vs **3 anak murah** | klaim `R1` di DSH | 120 mnt |

**Gate:** kalau 2b.2 menemukan >30% hasil anak tidak dipakai, itu **temuan
lebih besar** dari guard — dan prioritas harus diubah.

---

## 5. FASE 3 — Bug state bocor (`P_state_bocor`)

**Kenapa di sini, bukan lebih awal:** `A4`. Ini bug nyata, tapi **tidak mendesak** —
4,4 MB masih kecil. Yang mendesak adalah yang membakar biaya tiap sesi.

**Tapi jangan ditunda terlalu lama:** ia tumbuh monoton.

### 5.1 ⚠️ Bahaya yang harus dihindari

`[READ]` `writes` **dipakai untuk penegakan batas** (`controller.mjs:507`):

```js
const writesSince = writesByRoot.get(root) || 0;
```

**Membersihkan entri sesi aktif akan me-reset hitungan → guard jadi longgar.**

### 5.2 Perbaikan aman

| Langkah | Aman? |
|---|---|
| **Dedup** saat merge (`Map` by root id) | ✅ aman — nilai akhir sama |
| Buang entri sesi yang **sudah selesai** | ✅ aman |
| Buang entri sesi **aktif** | ❌ **JANGAN** |
| Beri TTL seperti `reservations` | ⚠️ hati-hati — bisa reset hitungan |

**Rekomendasi: dedup saja dulu.** Itu mengurangi 57.026 → 642 tanpa mengubah perilaku.

### 5.3 Verifikasi

```bash
# sebelum
python3 -c "import json;d=json.load(open('$HOME/.dsh/routing-guard-state.json'));print(len(d['writes']))"
# sesudah
# target: turun drastis, tapi suite tetap 170
```

**Gate:** kalau ada tes guard yang gagal karena hitungan berubah → **rollback**.

---

## 6. FASE 4 — Pipeline Dreaming Lintas-Sesi & Cache Cold-Turn (`V1` + `O1`)

### 6.1 Pipeline "Dreaming" Batch Mingguan (`R_V1_dreaming_pipeline`)

`[READ]` Dari `V1` (Lamis Mukta): agen di dalam sesi buta terhadap pola kegagalan lintas-sesi.
Kita sudah punya `raw/measure/hitung-biaya.py` dan `raw/measure/nilai-tool.py`.

| # | Tugas | Output | Estimasi |
|---|---|---|---|
| 4.1 | Bungkus `hitung-biaya.py` + `nilai-tool.py` + `bangun-graph.py` menjadi 1 skrip audit batch (`dream-audit.py`) | Laporan otomatis: top error berulang, break rate, drift rute subagent | 45 mnt |

### 6.2 Cache Cold-Turn (jika Fase 0.1 membuka jalan)

**Syarat:** hanya dikerjakan kalau **fase 0.1** menemukan penyebabnya **bisa diperbaiki**.

| Temuan fase 0.1 | Aksi |
|---|---|
| Penyebab = prefix berubah (compaction / injeksi `available_skills` 2.030×) | 🔧 perbaiki — peluang 6% |
| Penyebab = TTL provider habis | ❌ tidak bisa diperbaiki, dokumentasikan |

**Jangan dikerjakan tanpa jawaban fase 0.1.** Kalau tidak, ini menebak.

---

## 7. FASE 5 — Uji Ralph vs Goal

**Syarat:** `ralph` harus di-mount dulu (`F_ralph_unmounted`).

### 7.1 Kenapa penting

`[READ]` `X_ralph_murah` — status `[GAP]`. Perkiraan: Ralph menang hanya >50 ronde,
tapi **belum diuji**.

Ini pertanyaan yang **mengubah cara memakai DSH**, bukan sekadar optimasi.

### 7.2 Rancangan uji

| Aspek | Rencana |
|---|---|
| Tugas | 5 tugas sama, dijalankan di kedua loop |
| Ukur | token total, biaya, waktu, kualitas hasil |
| Panjang | 5, 20, 50 ronde |
| Hipotesis | Ralph lebih murah di >50 ronde |

**Output:** tabel biaya vs panjang tugas. Itu yang menentukan rekomendasi.

---

## 8. FASE 6 — Graph & pemangkasan tool (jika perlu)

**Status: `A4` — jangan dikerjakan tanpa kebutuhan nyata.**

| Rencana | Status |
|---|---|
| `R_graphify_ast` | hanya kalau analisis kode jadi bottleneck |
| `R_tolak_langgraph` | sudah otomatis — DSH tidak pakai LangGraph |
| `R_subgraf_suffix` | hanya kalau menyambung knowledge graph |
| Pemangkasan tool | ❌ **dibatalkan** — `F_44tool`: 32/33 dipakai |

---

## 9. Ringkasan urutan

```
FASE 0  Ukur 4 hal (read-only, nol risiko)
   ↓
FASE 1  Perbaiki akar: aturan di prompt (4 tugas)
   ↓      ← ini yang menghemat paling banyak, paling murah
FASE 2  Guard anti-pengulangan (6 langkah, warn dulu)
   ↓
FASE 2b ★ Ukur orkestrasi (8,4% panggilan = 38,7% gagal)
   ↓
FASE 3  Bug state bocor (dedup saja)
   ↓
FASE 4  Cache cold-turn (HANYA kalau fase 0 membuka)
   ↓
FASE 5  Uji Ralph vs Goal (butuh mount dulu)
   ↓
FASE 6  Graph & tool (hanya kalau perlu)
```

### 9.1 Mengapa fase 1 sebelum fase 2

Ini **pembalikan dari rencana awal saya** (`P0` menaruh guard sebagai P0).

| | Guard dulu | Aturan dulu (revisi) |
|---|---|---|
| Model tetap mencoba? | ✅ ya, tapi diblokir | ❌ tidak, karena tahu |
| Step terbuang | tetap ada | hilang |
| Risiko false positive | ada | tidak ada |
| Menyentuh DSH? | tidak | sebagian |

**Data yang mengubahnya:** 26,1% kegagalan karena aturan tidak diketahui (`A_guard_261`).
Guard tidak menyembuhkan itu — hanya mengubah percobaan menjadi penolakan.

---

## 10. Estimasi dampak per fase

`[COMPUTED]` Dari data `P1` dan `O2`.

| Fase | Dampak biaya | Dasar | Keyakinan |
|---|---|---|---|
| 0 | 0% (pengukuran) | — | — |
| **1** | **~10–20%** | 521 kegagalan policy | ⭐⭐⭐ |
| 2 | 3–5% (sisa setelah fase 1) | 691 sia-sia | ⭐⭐ |
| **2b** | **belum diketahui** — bisa besar | 21,2% biaya di anak, 45% di model premium | ⭐ |
| 3 | tidak langsung (disk/memori) | 89× duplikasi | ⭐⭐⭐ |
| 4 | 6% | cold turn | ⭐⭐ |
| 5 | tidak diketahui | `[GAP]` | ⭐ |
| 6 | ~0% | terbantah | — |

**Catatan jujur:** fase 1 dan 2 **tumpang tindih**. Kalau fase 1 berhasil
menghilangkan 80% kegagalan, fase 2 hanya menangani sisanya.

**Jangan jumlahkan angkanya.** Total realistis: **15–25%**, bukan 30–35%.

---

## 11. Yang TIDAK dikerjakan, dan kenapa

| Yang menggoda | Kenapa tidak |
|---|---|
| Kurangi 44 tool | `F_44tool` — 32/33 dipakai, terbantah |
| Pakai LangGraph | `R_tolak_langgraph` — workflow() cukup |
| Graph untuk semua memori | `A_graphrag_331k` — 377× lebih mahal |
| Guard dengan hash argumen | `X_hash_argumen` — tidak akan cocok |
| Naikkan Ralph tanpa uji | `X_ralph_murah` — `[GAP]`, belum terbukti |
| Batching paksa | dependensi belum dipetakan |

---

## 12. Gate penerimaan tiap fase

Supaya tidak ada fase yang "selesai" tanpa bukti.

| Fase | Gate |
|---|---|
| 0 | 4 jawaban tertulis, bisa dirujuk |
| 1 | tingkat gagal turun >50% pada 3 tool |
| 2 | tes regresi `b8ab8a8e` lulus + suite tetap 170 + false positive <5% |
| 3 | `writes` turun drastis **dan** suite tetap 170 |
| 4 | cold-turn turun, dibuktikan dengan angka sebelum/sesudah |
| 5 | tabel biaya Ralph vs Goal terisi |
| 6 | — (hanya jika perlu) |

**Aturan:** suite turun dari 170 = **rollback**, bukan "perbaiki nanti".

---

## 13. Urutan kalau waktu terbatas

Kalau hanya punya 2 jam:

| Prioritas | Tugas | Waktu |
|---|---|---|
| 1 | Fase 0.2 (hitung tool per profil) | 15 mnt |
| 2 | Fase 1.1 + 1.2 + 1.3 (aturan ke prompt) | 60 mnt |
| 3 | Ukur ulang dengan `nilai-tool.py` | 20 mnt |
| 4 | Fase 3 dedup (kalau sempat) | 25 mnt |

**Yang memberi hasil tercepat:** aturan ke prompt. Murah, tidak menyentuh DSH,
langsung menghemat.

**Yang paling berisiko:** fase 2 (guard) — butuh tes merah dulu dan pengukuran
false positive. Jangan buru-buru.

---

## 14. Sumber

- `new/G1-peta-pengetahuan.md` — graph dependensi
- `new/P0-RENCANA-guard-anti-pengulangan.md` — detail fase 2
- `new/P1-pengukuran-nyata.md` — angka biaya
- `new/O1-audit-optimasi.md` — bug state, cold turn, batching
- `new/O2-nilai-tool.md` — tingkat gagal per tool
- `new/S2-sintesis-loop-graph-dsh.md` — teori loop
- `AGENTS.md` — aturan plugin read-only, baseline 170 tes
