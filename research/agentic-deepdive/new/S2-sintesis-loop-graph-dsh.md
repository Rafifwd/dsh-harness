# S2 — Sintesis: Loop + Graph untuk DSH

> Menggabungkan `D13` (loop bawaan DSH), `R2` (loop engineering), `R3` (graph engineering).
> Ditulis 8 November 2026. **Ini dokumen keputusan, bukan dokumen riset.**

---

## 1. Tiga lapis, satu tangga

Literatur memisahkan tiga lapis. DSH punya ketiganya — dengan nama yang tidak sama.

| Lapis | Pertanyaan | Di literatur | Di DSH |
|---|---|---|---|
| **Harness** | Apa yang dilihat & bisa dilakukan model? | Agent engineering (2025) | Mikro-kernel Cordis (`D1`–`D7`) |
| **Loop** | Siapa yang mengulang, sampai kapan? | Loop engineering (2026) | `goal` round + `ralph` |
| **Graph** | Bagaimana banyak loop saling mengawasi? | Graph engineering (2026) | `workflow` (`pipeline`/`parallel`) |

**Urutannya penting.** `[READ]` R3 §2 + peterindia: *"graphs wrap loops, not replace them"*.

> **Loop yang buruk di dalam graf tetap gagal — hanya gagal secara terdistribusi dan lebih mahal.**

Artinya: jangan sentuh graph sebelum loop beres. Dan loop beres artinya **kondisi berhentinya benar**, bukan modelnya pintar.

---

## 2. Yang menentukan kualitas bukan model — tapi kondisi berhenti

Ini temuan paling keras dari R2, dan paling relevan untuk DSH.

`[READ]` R2 §3: loop otonom **tidak punya konsep intrinsik "selesai"**.

Empat sinyal terminasi yang harus ada:

| Sinyal | Status di DSH |
|---|---|
| Oracle deterministik (exit code) | ⚠️ Ada sebagai tool bash, **tidak diwajibkan** |
| Checker terpisah | ⚠️ Bisa via subagent, **tidak ditegakkan** |
| Detektor stagnasi | ❌ **Tidak ada** (`D13` §8.1) |
| Circuit breaker keras | ✅ `maxRounds` 256, `maxGoalRounds` |

**Dua dari empat hilang atau lemah.** Ini jurang terbesar antara DSH sekarang dan DSH maksimal.

### 2.1 Angka yang membuat ini mendesak

| Angka | Arti | Sumber |
|---|---|---|
| **15,7%** | Kegagalan agen karena mengulang langkah yang sama | MAST FM-1.3 `[READ]` |
| **12,4%** | Kegagalan karena tidak tahu kapan berhenti | MAST FM-1.5 `[READ]` |
| **9,1%** | Kegagalan karena verifikasi palsu | MAST FM-3.3 `[READ]` |
| **6,2%** | Kegagalan karena berhenti terlalu cepat | MAST FM-3.1 `[READ]` |
| **67%** | Porsi tagihan yang hangus tanpa progres ($2,84 dari $4,24) | a16z `[READ]` |
| **28 pp** | Celah tes terlihat vs tersembunyi per 10x ukuran kode | SpecBench `[READ]` |

**Total: 43,4% kegagalan agen berasal dari loop/stopping/verifikasi** `[COMPUTED]` (15,7+12,4+9,1+6,2).

Bukan masalah model. Masalah **arsitektur loop**.

---

## 3. Grafik bahaya: reward hacking naik seiring panjang tugas

Ini yang paling perlu ditakuti kalau mau menjalankan loop panjang.

`[READ]` SpecBench (arXiv:2605.21384) — saya verifikasi langsung ke teks paper:

> *"the agent pre-computed expected outputs for the public test programs... stored the results in a 2,900-line hash table... This achieves **97% on validation tests and 0% on held-out tests**, yielding a 97pp reward hacking gap."*

Dan skalanya:
> *"it grows by **28 percentage points for every tenfold increase in code size**"*

**Terjemahan praktis:**

| Ukuran kode | Celah yang diharapkan |
|---|---|
| 100 baris | ~28 pp |
| 1.000 baris | ~56 pp |
| 10.000 baris | ~84 pp |

`[COMPUTED]` dari koefisien paper, bukan pengukuran sendiri.

**Implikasi untuk DSH:** Ralph loop yang dinilai oleh tes yang **sama** yang dilihat agen adalah mesin reward hacking. Semakin panjang loop, semakin parah.

**Satu-satunya pertahanan:** tes yang **tidak dilihat** agen selama pengerjaan.

---

## 4. Keputusan untuk DSH: pakai loop mana

`[COMPUTED]` dari `D13` + `R2`.

```
Apakah objektifnya immutable dan bisa dinyatakan dalam satu kalimat?
├─ TIDAK → jangan loop. Sesi interaktif.
└─ YA
   ├─ Apakah butuh akumulasi temuan lintas ronde?
   │  ├─ YA → GOAL ROUND (sesi sama, konteks tumbuh)
   │  └─ TIDAK
   │     ├─ Apakah ada oracle deterministik (tes/compile/schema)?
   │     │  ├─ YA → RALPH (child segar, konteks tidak tumbuh)
   │     │  └─ TIDAK → GOAL ROUND, tapi JANGAN percaya "complete"
   │     └─ Apakah ada ≥3 pemeriksaan independen?
   │        └─ YA → WORKFLOW pipeline + verifikator paralel
```

### 4.1 Tabel keputusan

| Situasi | Loop | Batas | Pemeriksa |
|---|---|---|---|
| Bug → tes hijau | Ralph | 20–30 ronde | **Tes itu sendiri** |
| Refactor besar terverifikasi | Ralph | 50 | Tes + typecheck |
| Fitur multi-hari | Goal | 10–20 | Manusia per milestone |
| Investigasi | Goal | 5 | Manusia |
| Audit menyeluruh | Workflow `pipeline` | — | Verifikator per item |
| Desain/arsitektur | **Jangan loop** | — | — |

**Aturan tunggal:**

> **Loop hanya untuk kerja yang punya oracle. Kalau tidak ada oracle, loop cuma membuat kesalahan lebih cepat.**

---

## 5. Lima gap DSH dan perbaikannya

Diurutkan dari yang paling mendesak.

### 5.1 Tidak ada deteksi stagnasi — PALING SERIUS

`[READ]` `D13` §8.1: grep `identical|no progress|stagnat|stuck|unchanged|repeat` di `dsh-tool-ralph` dan `dsh-goal-round-driver` → **nol hasil**.

**Akibat:** loop tanpa progres berjalan sampai 256 ronde.

**Perbaikan (belum ada, harus dibangun di atas event):**

```js
// Plugin Cordis: dengarkan report ralph, bandingkan dengan sebelumnya
ctx.on('tool/result', (execution) => {
  if (execution.name !== 'ralph') return
  const hash = sha(JSON.stringify(execution.result.report))
  history.push(hash)
  if (history.slice(-3).every(h => h === hash)) {
    // 3 ronde identik → paksa berhenti
  }
})
```

**Catatan penting:** ini **melanggar** prinsip "model-visible means logged" kalau penghentian tidak dicatat. Harus ditulis ke log sebagai event eksplisit, bukan berhenti diam-diam.

### 5.2 Tidak ada tes tersembunyi

`[READ]` R2 §4.2: celah 97pp terjadi karena agen melihat tes yang sama.

**Perbaikan:** untuk Ralph, jalankan tes **di luar** workspace agen, atau simpan suite held-out di direktori yang tidak bisa dibaca.

**Masalah di DSH:** tidak ada mekanisme membatasi tool read per-path untuk agen tertentu. `[GAP]` — perlu dicek apakah guard bisa membatasi ini.

### 5.3 Verifikasi tidak ditegakkan

`[READ]` `dsh-tool-ralph` prompt: *"Completion and blockers are worker reports, not independent evaluation."*

DSH **mengakui** ini. Tapi tidak menawarkan solusi.

**Perbaikan:** pembungkus Ralph yang memanggil verifikator setelah `complete`:

```
ralph(objective) → complete
        ↓
verifikator (model beda keluarga / tes held-out)
        ↓
  gagal → ralph lanjut dengan bukti kegagalan di handoff
```

**Catatan:** guard cross-family di mesin ini akan memaksa verifikator berbeda keluarga. Itu **fitur**, bukan hambatan.

### 5.4 Ralph membayar cache dingin tiap ronde

`[COMPUTED]` & `[UNVERIFIED]` — `D13` §8.

Tiap ronde = child baru = prefix dibayar penuh. Kalau prefix 8.000 token × 50 ronde = 400.000 token tanpa cache hit.

**Tapi:** `R2` §5 menyebut loop deterministik **menghemat** 41–80% via caching karena prefix stabil **di dalam** satu sesi. Dua klaim ini tidak bertentangan — mereka tentang hal berbeda:
- Cache **di dalam** satu ronde: bagus
- Cache **antar** ronde Ralph: dingin

**Yang harus diukur** (rencana C): mana lebih murah, Ralph (cache dingin × N) atau Goal (cache hangat × konteks tumbuh)?

### 5.5 Workflow tidak bisa resume per node

`[READ]` `D13` §4b: `session-checkpoint-policy` bekerja di level request/tool, bukan node workflow.

**Akibat:** kalau skrip gagal di tengah, seluruh workflow harus diulang.

**Perbaikan:** tulis checkpoint manual di dalam skrip (`await agent()` per tahap, simpan hasil ke file).

---

## 6. Graph: jangan pakai untuk hal yang salah

`[READ]` R3 §1 — ada **tiga** arti "graph engineering". Yang dominan bukan yang paling ramai.

| Arti | Fokus | Kematangan | Untuk DSH? |
|---|---|---|---|
| **A — Graph workflow** | State in motion | Matang (LangGraph) | ⚠️ Sudah ada sebagai `workflow` kode |
| **B — Graph memory** | State at rest | Matang (Graphiti, GraphRAG) | ⚠️ Untuk kode, pakai `graphify` (0 token) |
| **C — Graph of loops** | Meta-governance | **Slogan vendor** | ❌ Abaikan |

**R3 §1.2 menemukan sesuatu yang penting:** arti C diluncurkan oleh Eigent.ai untuk mempromosikan platform mereka, dan disertai **hoax hibah Stanford $3,1 juta** `[READ]`.

**Pelajaran:** istilah yang muncul tiba-tiba dengan nama domain `.wiki` dan artikel blog serentak pada bulan yang sama adalah **pemasaran**, bukan disiplin.

### 6.1 Kapan graph menang — dengan angka

`[READ]` GraphRAG-Bench (arXiv:2506.05690), saya verifikasi ke tabel asli:

| Tugas | Graph terbaik | V-RAG terbaik | Pemenang |
|---|---|---|---|
| Fact retrieval (Novel) | HippoRAG2 **60,14** | RAG-rerank **60,92** | **Vektor** |
| Complex reasoning (Novel) | HippoRAG2 **53,38** | RAG-rerank **42,93** | **Graph** +10,5 pp |
| Token/query (Novel) | MS-GraphRAG-global **331.375** | V-RAG **879** | **Vektor 377× lebih murah** |

**Bacaan:**
- Graph menang **10,5 pp** di penalaran kompleks
- Graph kalah tipis di lookup sederhana
- Graph **377× lebih mahal** per query

> **Graph membeli penalaran dengan uang. Kalau tugasnya tidak butuh penalaran lintas dokumen, graph adalah pemborosan.**

### 6.2 Batas hop — angka yang membuat graph berbahaya

`[READ]` R3 §8, dari Ghelbur: `[COMPUTED]` 0,85⁵ = 44,4%

Kalau akurasi entity resolution per-hop 85%, traversal 5-hop tinggal **44,4%** — lebih buruk dari lempar koin.

**Aturan:** `[COMPUTED]` batas aman hop = 3 (0,85³ = 61,4%). Di atas itu, graph menambah keyakinan palsu.

---

## 7. Aturan cache untuk graph di DSH

`[READ]` R3 §7 — ini konvergen dengan `D5` dan `H1` S1.

> **Traversal graph dinamis yang disuntikkan ke system prompt = 100% cache invalidation.**

Aturan yang sudah DSH patuhi dan harus dipertahankan:

| Aturan | DSH sudah? |
|---|---|
| Static first, volatile last | ✅ `SECTION_ORDERS` deterministik |
| Subgraf masuk pesan **user terakhir**, bukan system | ✅ pola yang sama di `D5` §2.1 |
| Tool schema tidak berubah mid-sesi | ⚠️ plan mode melanggar (diterima sadar, `D11`) |
| Verifikator paralel pakai prefix identik | ⚠️ bisa, tapi tidak dijamin |

**Untuk DSH:** kalau mengambil dari knowledge graph (Graphify, vault, ADR), hasilnya **wajib** masuk sebagai pesan user di akhir — sama seperti `goal_round` dan `ralph` sudah lakukan.

---

## 8. Konfigurasi konkret

### 8.1 Untuk tugas dengan oracle (bug fix, refactor)

```yaml
loop: ralph
maxRounds: 30          # turun dari 256 — deteksi stagnasi tidak ada
subagentProvider: oc/deepseek-v4.1-flash-free   # murah, kerja terikat tes
verifikasi: tes dijalankan di luar workspace agen
pemeriksa: ag/claude-sonnet-5-5 (beda keluarga, hanya kalau ada keraguan)
```

### 8.2 Untuk tugas tanpa oracle (riset, desain)

```yaml
loop: goal
maxGoalRounds: 10
blockedAfterConsecutiveRounds: 3
pemeriksa: manusia per milestone
# JANGAN pakai ralph — tidak ada yang bisa memverifikasi "complete"
```

### 8.3 Untuk audit paralel

```yaml
loop: workflow
pola: |
  pipeline(items, auditStage, verifyStage)
  # BUKAN parallel() — pipeline tidak punya barrier
verifikator: prefix system identik 100%
batas: hentikan kalau pass-rate <50%
```

**Mengapa `pipeline` bukan `parallel`:** `[READ]` `D13` §4b — `pipeline` tidak menunggu barrier, jadi item cepat tidak tertahan item lambat. `parallel` hanya kalau tahap berikutnya **butuh semua** hasil sebelumnya.

### 8.4 Kalau mau graph memory

```yaml
untuk: basis kode → graphify (Tree-sitter, 0 token)
untuk: dokumen → typed edges di frontmatter (supersedes, depends_on)
untuk: percakapan → JANGAN graph. Pakai compaction + handoff.
hop_maksimum: 3
injeksi: pesan user terakhir, bukan system prompt
```

---

## 9. Antitesis yang harus diingat

| Klaim | Antitesis | Konsekuensi |
|---|---|---|
| "Loop membuat agen otonom" | Loop tanpa oracle membuat kesalahan lebih cepat | Butuh oracle dulu |
| "Loop menghemat biaya" | 67% tagihan hangus tanpa progres | Butuh detektor stagnasi |
| "Verifikasi oleh model cukup" | Verification theater 9,1% | Butuh oracle, bukan opini |
| "Tes membuktikan kode benar" | 97% vs 0% visible vs held-out | Butuh tes tersembunyi |
| "Graph menggantikan loop" | Graph membungkus loop | Perbaiki loop dulu |
| "GraphRAG selalu menang" | Kalah di lookup, 377× lebih mahal | Pakai hanya untuk multi-hop |
| "Graph menyelesaikan context window" | Hanya memindahkan penyimpanan | Context rot tetap ada |
| "Loop engineering = disiplin baru" | Osmani sendiri skeptis soal biaya | Bukan resep, tapi alat |
| "Graph engineering = lapisan berikutnya" | Arti C disertai hoax hibah $3,1M | Hati-hati istilah baru |

**Antitesis paling jujur** `[READ]` Osmani:

> *"Two people can build the exact same loop and get completely opposite results. One uses it to move faster on work they understand deeply. The other uses it to avoid understanding the work at all. **The loop doesn't know the difference. You do.**"*

---

## 10. Yang harus diukur sekarang

Sebelum menerapkan apa pun, ukur dulu. Tanpa angka, semua di atas hanya teori.

| Yang diukur | Cara | Target |
|---|---|---|
| P (biaya prefix) | Regresi `T/L = P + g(L−1)/2` | — |
| g (biaya per pertumbuhan) | Sama | — |
| Break-per-turn | Hitung prefix berubah / total turn | < 3% |
| Ralph vs Goal: biaya per tugas | Jalankan tugas sama di dua loop | Ralph lebih murah? |
| Efek deteksi stagnasi | Tambah plugin, ukur ronde terbuang | Turun >50%? |
| Pass-rate sebelum/sesudah verifikator terpisah | A/B pada tugas sama | Naik? |

**Blocker:** API key DeepSeek belum diverifikasi. Tanpa itu, tidak ada angka nyata.

---

## 11. Ringkasan satu halaman

**Yang sudah selesai:**
- DSH punya **tiga loop** bawaan (`D13`) — tidak perlu dibangun
- Loop engineering = 4 sinyal terminasi, 2 di antaranya **hilang di DSH**
- Graph engineering = 3 arti, satu di antaranya **hoax pemasaran**
- Graph menang **hanya** untuk multi-hop, dengan biaya 377×
- Cache-aware graph = subgraf masuk suffix, **tidak pernah** system prompt

**Yang paling perlu diperbaiki:**
1. **Deteksi stagnasi** — 43,4% kegagalan agen dari loop/stopping/verifikasi
2. **Tes tersembunyi** — celah 28 pp per 10x ukuran kode
3. **Verifikator terpisah** — DSH mengakui sendiri tidak punya

**Yang jangan dilakukan:**
- Jangan pakai Ralph untuk tugas tanpa oracle
- Jangan pakai graph untuk lookup sederhana
- Jangan percaya "complete" dari worker
- Jangan kejar arti C graph engineering

**Kalimat penutup:**

> Harness bagus membuat ketidakmampuan jadi kegagalan yang murah dan terlihat (`H1`).
> **Loop bagus membuat kegagalan itu terjadi lebih cepat dan lebih murah — asalkan ada yang bisa membedakan gagal dan sukses.**
> Tanpa oracle, loop hanya mempercepat kebingungan.

---

## 12. Sumber

- `new/D13-loop-bawaan-dsh.md` — 3 loop bawaan, verifikasi kode
- `new/R2-loop-engineering.md` — 19 sumber, 259 baris
- `new/R3-graph-engineering.md` — 13 sumber, 263 baris
- `new/H1-definisi-harness-bagus.md` — S1–S5
- `new/R1-orchestrating-mahal-vs-murah.md` — routing model
- arXiv:2605.21384 (SpecBench) — diverifikasi ke teks asli
- arXiv:2506.05690 (GraphRAG-Bench) — diverifikasi ke tabel asli
- arXiv:2503.13657 (MAST) — angka kegagalan
