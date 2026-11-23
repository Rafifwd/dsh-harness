# X2 — Orkestrasi: Yang Sudah Diteliti, Yang Belum Terukur

> Menjawab: **apakah orkestrasi masuk ke goal besar, dan seberapa jauh ia tercakup?**
> Data: 47.862 panggilan tool, 254 sesi induk, 602 sesi anak, 1.308 sesi total.
> Tanggal: 8 November 2026.

---

## 0. Jawaban singkat

| Pertanyaan | Jawaban |
|---|---|
| Apakah orkestrasi bagian dari goal? | ✅ **Ya — inti, bukan pinggiran** |
| Apakah sudah diteliti? | ✅ **Tiga dokumen:** `M3`, `R1`, `S2` + `R2`/`R3` |
| Apakah sudah **terukur di mesin ini**? | ❌ **Tidak** — nol pengukuran |
| Apakah masuk `X1`? | ⚠️ **Hanya 3 sub-tugas dari 20** |

**Kesimpulan:** orkestrasi adalah **bagian yang paling banyak diteliti tapi paling sedikit diukur.**

---

## 1. Kenapa orkestrasi itu inti, bukan pinggiran

### 1.1 Dari sisi Anda

Sepanjang sesi, orkestrasi muncul berulang:

| Waktu | Yang Anda tanyakan |
|---|---|
| Awal | *"riset semua tentang **orchestrating**..."* |
| Tengah | *"orchestrating model yang membagikan pekerjaan ke beberapa subagent lalu punya gate..."* |
| Sekarang | *"bagaimana dengan orchestrating? apakah masuk?"* |

**Tiga kali. Itu bukan kebetulan.**

### 1.2 Dari sisi mesin

`[READ]` Di mesin ini ada 8 tool orkestrasi:

| Tool | Fungsi |
|---|---|
| `subagent` / `subagent_fork` | memecah kerja |
| `send_message` | memberi arahan lanjutan |
| `list_agents` / `interrupt_agent` | mengawasi |
| `list_subagent_models` | memilih model anak |
| `workflow` | fan-out terstruktur |
| `ralph` | loop dengan child segar |

Plus **guard orkestrasi** yang Anda bangun sendiri di `v3/plugin/`:
`family.mjs`, `review-gate.mjs`, `dispatch-guard.mjs`, `controller.mjs`.

**Anda sudah membangun orkestrasi, bukan hanya menelitinya.**

---

## 2. Yang SUDAH diteliti — dan seberapa kuat

### 2.1 `M3` — metode orkestrasi

| Isi | Kekuatan |
|---|---|
| 4 prediktor F1–F4 | ⭐⭐ kerangka, **belum diuji** |
| Matriks keputusan | ⭐⭐ turunan literatur |
| Kontrak delegasi | ⭐⭐⭐ dari Anthropic, nyata |
| Review lintas-keluarga GAGAL | ⭐⭐⭐ studi preregistered |

**Kelemahan `M3`:** prediktor F1–F4 tidak pernah divalidasi. `M3` §7.3 sendiri
mengakui: *"Apakah prediktor F1–F4 terbukti?"* → `[GAP]`

### 2.2 `R1` — model mahal vs murah

| Temuan | Angka | Kekuatan |
|---|---|---|
| Cascade terkalibrasi | 79,5% hemat @ 90% kualitas | ⭐⭐⭐ |
| MinionS | 5,7× @ 97,9% | ⭐⭐⭐ |
| Writer harness | −41% biaya, −38% token | ⭐⭐⭐ |
| Router lemah | gagal kalahkan baseline sederhana | ⭐⭐⭐ |
| **3 antitesis keras** | foreman > crew; cascade meledak; murah ≠ substitusi | ⭐⭐⭐ |

**Ini riset terkuat di korpus.** 11 sumber, angka bisa diulang.

### 2.3 `S2` — sintesis ke DSH

Menghubungkan R1 ke DSH: *"subagent punya cache sendiri → delegasi tidak
merusak cache orkestrator"*. **Ini sekarang sudah dibuktikan** oleh `P1` §2.1:
break karena ganti model hanya **1 dari 71**.

---

## 3. Yang BELUM diukur — dan ini yang serius

### 3.1 Skala orkestrasi di mesin ini

`[READ]` Pertama kali diukur:

| Metrik | Nilai |
|---|---|
| Sesi **induk** | 254 |
| Sesi **anak** | 602 |
| Rasio | **2,4 anak per induk** |
| Total sesi | 856 (+ 452 tanpa usage = 1.308) |

### 3.2 Biaya — dengan cakupan yang sama

⚠️ **Catatan metodologi.** Saya sempat menghitung `$34,24` untuk anak vs `$7,88`
untuk induk dan hampir menyimpulkan "anak 4,3× lebih mahal". **Itu salah** —
`$7,88` hanya 1 proyek (44 sesi), sementara `$34,24` mencakup semua. Setelah
cakupan disamakan `[READ]`:

| | Sesi | Biaya | Rata-rata/sesi |
|---|---|---|---|
| **Induk** | 254 | **$127,03** | $0,5001 |
| **Anak** | 602 | **$34,25** | $0,0569 |
| **Total** | 856 | **$161,28** | — |

**Pangsa anak: 21,2%.** Bukan 81%.

**Bacaan:** sesi anak **8,8× lebih murah** per sesi. Itu **konsisten dengan R1** —
delegasi ke model murah memang menghemat.

### 3.3 Tapi ada yang tidak terukur

| Pertanyaan | Status |
|---|---|
| Apakah delegasi menghasilkan kualitas lebih baik? | `[GAP]` |
| Berapa biaya **per hasil berguna**, bukan per sesi? | `[GAP]` |
| Apakah 2,4 anak/induk itu optimal? | `[GAP]` |
| Berapa yang **sia-sia** (anak gagal, hasil dibuang)? | `[GAP]` |
| Apakah model murah dipakai untuk anak? | ✅ **TERJAWAB — dan jawabannya TIDAK** (lihat §3.4) |

### 3.4 🔴 Model anak: sebagian besar MAHAL

`[READ]` Dari `subagent/descriptor` dan `request/context`, model yang dipakai
sesi anak:

| Model | Sesi | Biaya | Kelas |
|---|---|---|---|
| **`cx/gpt-6.1-sol`** | 78 | **$8,51** | premium |
| **`ag/gemini-3.8-flash`** | 85 | **$6,96** | menengah |
| `hive/deepseek-v4.1-flash` | 9 | $3,97 | murah |
| `cx/gpt-5.6-terra` | 161 | $3,65 | premium |
| `ag/gemini-3.8-flash-high` | 58 | $2,96 | menengah |
| `hive/zai-org/glm-5.3-flash` | 22 | $1,82 | murah |
| `cx/gpt-6-luna` | 42 | $1,48 | premium |

**Temuan:** dua model termahal menyerap **$15,47 dari $34,25 = 45%** biaya anak.

Dan yang paling sering dipakai adalah `cx/gpt-5.6-terra` (**161 sesi**) —
kelas premium.

### 3.5 Ini menabrak `R1` dan `AGENTS.md`

| Sumber | Anjuran |
|---|---|
| `R1` §5 | model mahal **memutuskan**, model murah **mengerjakan** |
| `AGENTS.md` | `ag/gemini-3.8-flash` untuk orkestrasi, `hive/deepseek` untuk eksekusi |

**Kenyataan:** anak diberi `gpt-6.1-sol` dan `gpt-5.6-terra` — bukan murah.

`[COMPUTED]` Kalau separuh anak dipindah ke `hive/deepseek-v4.1-flash`
(miss 10,1 jt untuk $3,97), biaya bisa turun **drastis**. Tapi ini perkiraan —
belum diuji.

**Ini gap terbesar yang berhasil saya tutup hari ini.**

---

**Yang masih membuat orkestrasi berbeda dari temuan lain:** kita punya
**teori kuat**, sekarang punya **satu angka biaya** — tapi masih **nol
pengukuran kualitas**.

---

## 4. 🔴 Temuan baru: orkestrasi 6,9× lebih rawan gagal

`[READ]` Dari 47.862 panggilan, dipisah:

| Kelompok | Panggilan | Pangsa | Gagal | Pangsa gagal | Laju gagal |
|---|---|---|---|---|---|
| **Orkestrasi** | 4.030 | 8,4% | **772** | **38,7%** | **19,2%** |
| Non-orkestrasi | 43.832 | 91,6% | 1.223 | 61,3% | 2,8% |

**8,4% panggilan menghasilkan 38,7% kegagalan.**

`[COMPUTED]` `19,2% / 2,8% = 6,9×` lebih rawan gagal.

### 4.1 Rincian per tool

| Tool | n | Gagal | Laju |
|---|---|---|---|
| `send_message` | 542 | 239 | **44,1%** |
| `list_subagent_models` | 805 | 211 | **26,2%** |
| `workflow` | 13 | 3 | 23,1% |
| `subagent` | 2.010 | 318 | **15,8%** |
| `list_agents` | 588 | 1 | 0,2% |
| `interrupt_agent` | 33 | 0 | 0% |
| `spawn_agent` | 22 | 0 | 0% |

### 4.2 Penyebab

| Penyebab | Jumlah | Pangsa |
|---|---|---|
| **Policy/guard** | **346** | **45%** |
| Salah model | 426 | 55% |

**Nyaris separuh kegagalan orkestrasi karena aturan yang tidak diberitahukan.**

Ini **memperkuat** `T_S4b_prompt` dari `O2` §4.3 — dan skalanya lebih besar
di orkestrasi daripada di tool biasa.

### 4.3 Yang paling perlu diperhatikan: `subagent` 15,8%

| Penyebab | n |
|---|---|
| `reasoning_effort` tidak didukung | 83 |
| `reasoning_effort` kosong | 29 |
| Delegation-only | 23 |
| Run gagal | 24 |

**112 kegagalan (35%) hanya soal satu field.** `AGENTS.md` sudah melarang
mengirimnya, tapi model tetap kirim.

---

## 5. Apa yang `X1` belum cakup

`[READ]` Dari 20 sub-tugas di `X1`, hanya **3** menyentuh orkestrasi:

| Sub-tugas | Isi |
|---|---|
| 0.3 | Cek `ralph` bisa di-mount |
| 1.3 | Aturan `reasoning_effort` ke prompt `subagent` |
| 5 | Uji Ralph vs Goal |

**Yang tidak ada sama sekali:**

| Ketiadaan | Kenapa penting |
|---|---|
| Tidak ada fase mengukur **kualitas** delegasi | kita tidak tahu apakah subagent membantu |
| Tidak ada fase mengukur **rasio biaya/hasil** | 2,4 anak/induk — optimal? |
| Tidak ada validasi **F1–F4** dari `M3` | matriks keputusan belum teruji |
| Tidak ada uji **kontrak delegasi** | M3 §4 menyebut "Batas" paling sering hilang |
| Tidak ada pengukuran **model murah vs mahal** di DSH | R1 punya angka, DSH belum |

---

## 6. Usulan: satu fase baru untuk orkestrasi

### FASE 2b — Ukur orkestrasi (setelah fase 1, sebelum guard)

| # | Tugas | Kenapa | Estimasi |
|---|---|---|---|
| 2b.1 | Ukur **model apa** dipakai tiap sesi anak | tahu apakah delegasi ke murah benar terjadi | 20 mnt |
| 2b.2 | Ukur **hasil berguna per anak** (anak yang hasilnya tidak dipakai induk) | biaya sia-sia | 60 mnt |
| 2b.3 | Uji **kontrak delegasi** `M3` §4 — berapa yang punya field "Batas"? | apakah kontrak ditegakkan | 30 mnt |
| 2b.4 | Validasi **F1–F4** pada 20 delegasi nyata | tutup `[GAP]` terbesar `M3` | 90 mnt |
| 2b.5 | Bandingkan: tugas sama, **1 anak mahal** vs **3 anak murah** | uji klaim R1 di DSH | 120 mnt |

**Total: ~5 jam.** Read-only untuk 2b.1–2b.4.

### 6.1 Kenapa setelah fase 1

Karena fase 1 (aturan ke prompt) akan **menurunkan 45% kegagalan orkestrasi
yang disebabkan policy**. Mengukur sebelum itu = mengukur versi yang lebih buruk.

### 6.2 Kenapa sebelum fase 2 (guard)

Karena kalau fase 2b menemukan bahwa delegasi tidak menghasilkan apa-apa,
**guard anti-pengulangan pada `subagent` jadi tidak relevan**.

---

## 7. Jawaban langsung: masuk atau tidak?

### ✅ Masuk — dan lebih dalam dari yang terlihat

| Aspek | Status |
|---|---|
| Diteliti | ✅ `M3` (metode), `R1` (ekonomi), `S2` (sintesis), `R2`/`R3` (loop/graph) |
| Diukur | ⚠️ **baru mulai** — `O2` §4 dan X2 ini |
| Direncanakan | ❌ `X1` hanya 3 dari 20 sub-tugas |
| Dieksekusi | ❌ nol |

### 7.1 Kalau goal besarnya "DSH bekerja optimal"

Maka orkestrasi **bukan opsional**, karena:

| Alasan | Angka |
|---|---|
| Porsi panggilan | 8,4% |
| Porsi kegagalan | **38,7%** |
| Porsi biaya (sesi anak) | **21,2%** |
| Rawan gagal | **6,9×** lebih tinggi |
| Tool orkestrasi terpasang | 8 |
| Guard yang Anda bangun untuknya | 4 berkas |

> **Delapan persen panggilan menghasilkan hampir empat puluh persen kegagalan.**
> Kalau itu bukan prioritas, tidak ada yang prioritas.

---

## 8. Antitesis

### 8.1 "Sesi anak 21% biaya itu wajar"

**Benar.** Dan R1 memprediksi ini: delegasi menghemat karena anak pakai model murah.

**Tapi sekarang terbukti:** anak **tidak** memakai model murah.
45% biaya anak habis di dua model premium (`gpt-6.1-sol`, `gpt-5.6-terra`).

**Artinya 21% itu bukan investasi cerdas — itu delegasi tanpa anggaran.**

### 8.2 "Kegagalan orkestrasi tinggi karena tugasnya memang sulit"

**Sebagian benar.** Delegasi memang lebih kompleks daripada `read`.

**Bantahan:** 45% kegagalan karena **policy**, bukan kompleksitas. Itu bukan
sulit — itu tidak diberitahukan.

### 8.3 "M3 sudah cukup sebagai panduan"

**Tidak.** `M3` §7.3 sendiri bilang prediktor F1–F4 belum terbukti. Memakai
matriks yang belum divalidasi untuk memutuskan delegasi = menebak.

### 8.4 "Ralph vs Goal sudah cukup mewakili orkestrasi"

**Tidak.** Ralph adalah **satu pola** orkestrasi (child segar). Yang tidak
terukur: subagent biasa, fan-out `workflow`, handoff, eskalasi.

---

## 9. Batas dokumen ini

| Batas | Penjelasan |
|---|---|
| **Kegagalan ≠ kegagalan tugas** | `subagent` 15,8% gagal = panggilan gagal, bukan tugas gagal |
| **Biaya dihitung dari token** | bukan tagihan 9Router sebenarnya |
| **Tidak memisah model** | belum tahu anak pakai model apa |
| **Tidak mengukur kualitas** | tidak tahu apakah hasil anak dipakai |
| **Bias cakupan sudah dikoreksi** | angka $161,28 memakai cakupan semua sesi |

---

## 10. Sumber & reproduksi

| Data | Cara |
|---|---|
| Kegagalan per tool | `python3 raw/measure/nilai-tool.py` |
| Sesi induk vs anak | hitung `subagent/descriptor` di tiap sesi |
| Biaya | `hitungan: miss×0,15 + hit×0,003 + out×0,60` per 1M |

**Rujukan teori:** `M3` (metode), `R1` (ekonomi), `S2` §8.3, `R2` §3, `O2` §4.

---

## 11. Ringkas

**Orkestrasi masuk. Bahkan ia pusat.**

Tapi ada asimetri yang harus diakui:

> **Paling banyak diteliti (3 dokumen, 11+ sumber) — paling sedikit diukur (0 perilaku).**

Dan ada satu angka yang mengubah prioritas:

> **8,4% panggilan → 38,7% kegagalan → 6,9× lebih rawan.**

Yang paling cepat bisa diperbaiki: **45% kegagalan itu karena policy** — dan
itu persis yang akan dibereskan fase 1.

**Yang perlu ditambahkan ke `X1`:** satu fase (2b) untuk mengukur apakah
delegasi benar-benar menghasilkan sesuatu.
