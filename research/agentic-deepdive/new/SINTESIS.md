# Sintesis — Kalau Mau Membangun Harness, Apa yang Ditiru dan Apa yang Dihindari

> Dokumen penutup rencana v2. Ditulis 8 November 2026.
> Menjawab satu pertanyaan: **dari 11 dokumen metode + DSH, apa yang benar-benar berguna?**

---

## Bagian 1 — Sepuluh hal yang harus ditiru

Ini yang punya bukti kuat dan mekanisme jelas.

### 1. Prefix statis, volatil di suffix

**Apa**: system prompt + tool schema tetap byte-identik; fakta yang berubah (waktu, cwd, kebijakan) masuk sebagai pesan `user` di akhir.

**Bukti**: tiga sumber independen — Claude Code (`<system-reminder>`), DSH (`Current runtime context` + semantik supersede), Neuralwatt (rekomendasi eksplisit). `[READ]`

**Cara menerapkan**: satu fungsi `assembleStablePrefix()` yang dipanggil sekali per sesi, satu fungsi `buildRuntimeContext()` yang dipanggil per turn dan di-append.

**Cara menguji**: first-changed-byte diff (M4 langkah 4).

---

### 2. Urutan seksi numerik eksplisit

**Apa**: setiap seksi prompt punya `order` numerik. Urutan tidak bergantung pada urutan pendaftaran.

**Bukti**: DSH `SECTION_ORDERS` (-1000 → 10200). Dan insiden nyata Codex: *"we failed to enumerate the tools in a consistent order, causing cache misses"*. `[READ]`

**Cara menerapkan**: konstanta bernama untuk setiap order, validasi bahwa tidak ada duplikat.

**Cara menguji**: daftar tool dalam urutan acak saat mount, cek prompt identik.

---

### 3. Compaction sebagai prefix yang sama, bukan system prompt baru

**Apa**: saat memanggil model untuk meringkas, gunakan **system prompt + tools + prefix yang sama persis** dengan percakapan induk; instruksi summarisasi di-append sebagai pesan user terakhir.

**Bukti**: DSH (komentar di kode: *"makes the auxiliary call a genuine prefix of the last routed request, so the provider's KV cache is reused instead of invalidated"*) dan Claude Code (blog). Dua vendor independen, pola identik. `[READ]`

**Cara menerapkan**: fungsi compaction yang menerima `(systemPrompt, tools, history)` dan menambahkan satu pesan user.

**Cara menguji**: ukur biaya panggilan compaction. Kalau mendekati biaya percakapan penuh uncached, prefix tidak cocok.

---

### 4. Dua lapis pemangkasan: prune dulu, ringkas kemudian

**Apa**: sebelum compaction penuh, pangkas tool result yang kebesaran.

**Bukti**: DSH punya dua plugin terpisah (`compaction-tool-result-pruner` → `compaction-basic`). Claude Code menyebut tool-result clearing sebagai *"the safest lightest touch form of compaction"*. `[READ]`

**Kenapa penting**: compaction penuh menulis ulang riwayat (mahal, merusak cache). Pruning hanya mengganti satu node.

**Cara menguji**: ukur berapa kali compaction penuh terpicu dengan dan tanpa pruning.

---

### 5. Fail-closed untuk izin

**Apa**: kalau sistem tidak bisa menentukan apakah aksi diizinkan, jawabannya **tidak**.

**Bukti**: DSH: *"`ctx.approval` one-shot prompt; **absent or unanswerable: deny**"*. Changelog harness: *"a permission step that denies when it cannot get an answer"*. `[READ]`

**Kenapa penting**: agen otonom tidak punya manusia untuk menjawab prompt. Sistem yang default-allow akan bocor; yang menunggu akan menggantung.

---

### 6. Pemisahan kebijakan yang bisa diubah vs yang tidak

**Apa**: dua jenis kebijakan:
- **Waterfall** — bisa di-`next()`, urutan bisa dimanipulasi plugin
- **Guard monotonik** — hanya bisa deny atau abstain, tidak bisa di-reorder

**Bukti**: DSH: *"monotonic guards run next... **deny or abstain; identity protected**"* dan *"owner policy that **must not be reordered** remains a registered guard"*. `[READ]`

**Kenapa penting**: kalau semua kebijakan adalah listener waterfall, plugin jahat bisa mendaftarkan listener yang melewati kebijakan. Guard mencegahnya.

Ini risiko yang **tidak saya antisipasi** di M2 sebelum membaca DSH.

---

### 7. Log peristiwa sebagai sumber, riwayat sebagai proyeksi

**Apa**: riwayat model **bukan** struktur terpisah; ia diproyeksikan dari log peristiwa append-only.

**Bukti**: DSH: *"The session log is the source of the context the model sees. `deriveMessages()` projects model history from it"* dan invarian *"**Model-visible means logged**"*. `[READ]`

**Cara menerapkan**: `appendEvent(e)` → `deriveMessages()` → prompt.

**Cara menguji**: matikan proses di tengah turn, restart, cek apakah request berikutnya byte-identik.

---

### 8. Pisahkan pesan yang berhasil dari percobaan yang gagal

**Apa**: `assistant/message` (berhasil) masuk riwayat model; `assistant/attempt` (gagal/retry/cancel) dicatat tapi **tidak** masuk riwayat.

**Bukti**: DSH: *"`assistant/attempt` retains settled failed, retried, cancelled, and stream-error attempts **without adding model history**"*. `[READ]`

**Kenapa penting**: mencatat kegagalan berguna untuk audit; memasukkannya ke riwayat mencemari konteks.

---

### 9. Review dengan sesi baru, bukan keluarga model berbeda

**Apa**: untuk review independen, buka **sesi baru** — bisa model yang sama.

**Bukti**: studi preregistered 183 sesi: review lintas-keluarga **gagal di 3/4 checkpoint**; *"the gain usually attributed to model diversity is mostly the gain of an independent second look, which a fresh same-model session provides"*. `[READ]`

**Keuntungan tambahan**: sesi baru dengan prefix sama = cache hit. Keluarga berbeda = cache miss.

**Peringatan**: ini **satu studi, satu sistem**. Hipotesis kerja, bukan dogma.

---

### 10. Ukur P dan g, bukan hanya total token

**Apa**: regresi `T/L = P + g(L−1)/2` memberi konteks awal (P) dan laju pertumbuhan (g). Titik impas `L ≈ 2P/g` menentukan mana yang harus dioptimasi.

**Bukti**: diukur pada 2.994 trial, direplikasi 3 dataset. Claude Code P=61.384 g=372 → impas 165; mini-swe-agent P=32.801 g=725 → impas 45. `[COMPUTED]`

**Batasan**: P **bukan konstanta** — pada satu trajektori Hermes, P=12.512 vs regresi 40.164 (selisih 3,2x). Model ini aproksimasi agregat.

---

### 11. Satu titik assembly untuk prompt **dan** tool schema

**Apa**: jangan pisahkan "prompt builder" dan "tool registry". Satukan sebagai satu `PromptAssembly { sections, tools }` dengan satu waterfall.

**Bukti**: DSH — ADR `tool-schemas-in-prompt-assembly` (implemented). Alternatif "loop query tool registry terpisah" ditolak karena: *"every interception that wants to shape 'what the model is told' (tool filtering, plan mode) would need **two listeners on two surfaces** instead of one assembly rewrite."* `[READ]`

**Kenapa penting**: kalau plan mode ingin mengubah prompt dan tool list sekaligus, dengan dua sistem terpisah kamu harus menulis dua listener yang harus tetap sinkron. Satu assembly = satu listener.

**Biaya**: terasa aneh secara konseptual — DSH sendiri mengakui *"slight conceptual surprise (schemas in a 'prompt' service)"*.

---

## Bagian 2 — Enam hal yang harus dihindari

### 1. Menaruh timestamp atau status dinamis di system prompt

**Bukti**: Neuralwatt mengukur **setiap** cache break di lab mereka berasal dari harness mengedit yang sudah dikirim. Contoh konkret: OpenCode 1.x menaruh tanggal ~2.000 token ke dalam prompt. `[READ]`

**Efek**: melewati tengah malam = membaca ulang hampir seluruh prompt.

---

### 2. Mengubah daftar tool di tengah sesi

**Bukti**: perubahan tool list terjadi pada 0,5% turn tapi menyumbang **19% dari semua re-read token**. `[READ]`

**Alternatif**: stub tetap + `defer_loading` (Claude Code), atau masking logit (Manus).

---

### 3. Mengganti file lama dengan penanda "superseded"

**Bukti**: omp melakukannya → satu edit di 62% posisi prompt memaksa **5.846 dari 15.520 token** dibaca ulang (37,7%). `[READ]`

**Alternatif**: append-only. Jangan pernah mengganti, hanya menambah.

---

### 4. Menganggap multi-agen selalu lebih baik

**Bukti**: Kim et al. — **+80,8%** di Finance Agent, **−70,0%** di PlanCraft. Tran & Kiela — dengan budget setara, single-agent menyamai atau mengalahkan. `[READ]`

**Prediktor**: hanya memecah kalau sub-bagian **benar-benar tidak saling melihat** dan baseline single-agent masih lemah (<45%).

---

### 5. Menyimpulkan kualitas dari cache hit rate

**Bukti**: opencode punya cache hit **99,1%** dan tetap **termahal** (194 panggilan, token/trial tertinggi). Cache menghemat harga per token, bukan jumlah token. `[COMPUTED]`

**Metrik yang benar**: break-per-turn dan uncached share, **plus** total token.

### 6. Compact berulang tanpa memikirkan prefix

**Bukti**: ADR DSH sendiri: *"the head checkpoint is rewritten every pass, so the request prefix takes a **full prompt-cache miss each time**, and earlier summaries are re-summarized generation after generation."* `[READ]`

**Masalahnya**: ringkasan biasa dipaksa memainkan dua peran yang bertentangan — **index** (harus beku, kronologis, murah) dan **working memory** (harus global, mutable, bisa direprioritaskan). *"A single summary can be neither well."*

**Alternatif**: pisahkan jadi **stub beku** (index, tidak pernah ditulis ulang) + **state checkpoint** (working memory, ditulis ulang). Prefix jadi `[system][stubs…][state][tail]` — miss hanya mulai dari titik state berubah, bukan dari posisi 0.

**Catatan**: ini masih `proposed` di DSH, belum diimplementasi.

---

## Bagian 3 — Yang DSH lakukan lebih baik dari metode saya

Tiga hal yang **tidak ada** di M2 sebelum saya membaca DSH:

| Temuan DSH | Mengapa penting |
|---|---|
| **Guard monotonik vs waterfall** | Mencegah plugin melewati kebijakan |
| **`assistant/attempt` terpisah dari `assistant/message`** | Audit tanpa mencemari konteks |
| **Tiga sumber kebenaran versi** (writer/finalized/released) | Membedakan "diimplementasi" / "diterima" / "terbit" |

Dan satu yang lebih umum: **efek reversibel**. Registrasi yang punya invers berarti unload plugin = prefix kembali ke semula. Ini menyelesaikan masalah cache yang berasal dari plugin lifecycle.

---

## Bagian 4 — Yang DSH belum selesaikan

| Masalah | Status |
|---|---|
| **Plan mode vs cache** | Fragmen 2.506 karakter di order 500 muncul/hilang → potensi cache break. Tidak ditemukan mekanisme yang mengatasinya. `[GAP]` |
| **Verifikasi** | Tidak ada seam atau titik ekstensi khusus. Verifikasi = tool biasa. |
| **Latensi** | Arsitektur 30+ event per turn, tidak ada angka latensi. |
| **Garbage collection** | Generasi sesi tidak pernah dihapus. Risiko disk penuh. |
| **Debugging** | 109 service, tidak ada dokumen cara melacak interaksi. |

---

## Bagian 5 — Checklist kalau kamu mulai membangun hari ini

Urut dari yang paling murah dan paling berdampak.

```
FONDASI (hari 1)
[ ] Log peristiwa append-only sebagai satu-satunya sumber
[ ] deriveMessages() memproyeksikan riwayat dari log
[ ] Fungsi assemblePrefix() dipanggil sekali per sesi
[ ] Fungsi buildRuntimeContext() di-append per turn

CACHE (hari 1-2)
[ ] Tidak ada timestamp/cwd/status di prefix
[ ] Tool didaftarkan dengan order numerik eksplisit
[ ] Verifikasi: first-changed-byte diff pada 50 turn

TOOL (hari 2-3)
[ ] Pipeline: pre-execute → guards → approval → execute → post-execute
[ ] Deny tidak melempar, tapi menghasilkan tool result
[ ] Approval yang gagal = deny
[ ] Kebijakan kritis sebagai guard, bukan waterfall listener

KONTEKS (hari 3-4)
[ ] Prune tool result besar sebelum compaction
[ ] Compaction memakai prefix yang sama, instruksi di pesan terakhir
[ ] Checkpoint diberi framing "jangan sebut ini ringkasan"

PENGUKURAN (hari 4)
[ ] Hitung P dan g, laporkan R²
[ ] Hitung break-per-turn (target <3%) dan uncached share (target <5%)
[ ] Hitung token/pass dan cost/pass, bukan per trial
```

---

## Bagian 6 — Yang harus diingat

**Tiga kesalahan yang paling mudah terjadi:**

1. **Mengukur hal yang salah.** Hit rate menyesatkan; token↔akurasi tidak stabil; `macro` bukan `pass^k`.
2. **Menggeneralisasi dari satu konfigurasi.** Peringkat harness berubah tanda antar model; korelasi −0,72 gugur di DeepSeek.
3. **Mempercayai klaim tanpa mekanisme.** "Preamble menentukan biaya" benar untuk trajektori pendek, salah untuk panjang.

**Satu prinsip yang bertahan di semua pengujian:**

> Jangan pernah mengedit apa yang sudah kamu kirim. Tambahkan saja.

Itu inti dari cache-stability, dan hampir semua kegagalan yang kami ukur berasal dari pelanggarannya.

---

## Sumber

Semua klaim di dokumen ini dirujuk ke `new/M1`–`M4` dan `new/D1`–`D7`, yang pada gilirannya merujuk ke `raw/` dan `packs/`.


---

## Bagian 7 — Verifikasi kode (8 Nov 2026)

Sebagian klaim di dokumen ini **sudah diverifikasi ke kode sumber DSH** (`~/.local/lib/npm/.../dsh`, 288 paket):

| Klaim | Status |
|---|---|
| `PLAN_POLICY` = 500 | ✅ terverifikasi (`d.ts:116`) |
| 18 fragmen adalah daftar lengkap | ❌ **salah** — ada **32 seksi** |
| Guard monotonik ada | ✅ terverifikasi, **lebih kuat** dari yang saya tulis (tipe `string \| undefined`, tanpa `allow`) |
| Threshold compaction 0,8 / retain 0,16 | ✅ terverifikasi (`index.js:15,17`) |
| `TOOL_CORDIS` ada di 2500 | ❌ tidak ada — paket ada, tapi tanpa seksi prompt |
| "Model-visible means logged" ditegakkan | ⚠ tidak ditemukan assertion |

**Pelajaran**: dokumen bisa usang. Untuk angka yang berlaku, periksa kode.

Detail: `D12-verifikasi-kode.md`.
