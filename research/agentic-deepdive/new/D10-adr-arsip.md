# D10 — ADR Arsip: Yang Menjawab Gap D5 dan Menambah Nuansa

> Lapisan 10. Ditulis 8 November 2026.
> Sumber: 8 ADR dari `.agents/notes/archived/architecture/`, diunduh ke `raw/dsh/adr/arch/`.
>
> Dari 185 ADR arsip, mayoritas adalah UI/web/desktop. Delapan yang dibaca dipilih karena relevan dengan metode.

---

## 1. Gap plan mode: TERJAWAB (sebagian)

Ini yang paling penting. Gap D5 §1.4 dan D9 §1.5 akhirnya punya jawaban.

### 1.1 ADR `sparse-first-party-prompt-section-orders`

Status `implemented`, diarsipkan 2026-09-04. `[READ]`

**Masalah yang mereka hadapi:**

> "Repository-owned system-prompt sections declared unrelated numeric literals across **more than twenty packages**. The main tool sequence occupied consecutive values from **100 through 117** and then used **half-step values** for insertions."

> "Equal orders used stable JavaScript sort behavior, which made **plugin activation order the effective tie-breaker**."

Dan bukti bahwa ini masalah nyata: `[READ]`

> "The Cordis/workflow prompt-order fix showed that **clean compositions can activate the same plugins in different orders and produce different request headers and snapshot results**."

### 1.2 Solusi

> "`@deepseek-ai/dsh-system-prompt` owns **private named allocations** for repository prompt sections and runtime contexts. Every repository contributor asks the live service for its typed placement through `ctx.systemPrompt.getSectionOrder(name)` instead of **importing a value or declaring a numeric literal**."

Aturan yang ditetapkan:
- Section values: **unique integers**, jarak minimal **10** antar nilai berurutan
- Context values: integer unik di **urutan terpisah**
- Tie-breaker: urut **nama section** (code-unit), bukan urutan aktivasi

### 1.3 Tabel alokasi lengkap (lebih lengkap dari yang saya tulis di D5)

| Grup | Entri |
|---|---|
| **Product opening** | `harness:identity` **−1000**, `harness:source` −900, `app:web-surface` −800, `deployment:persona` **0** |
| **Work modes** | `plan:policy` **500**, `team:policy` 600 |
| **Invocation prelude** | `tools:ptc-only` 800, `context:file-reference` 900 |
| **Local tools** | `tool:bash` **1000**, `tool:pwsh` 1010, `tool:read` 1100, `tool:write` 1200, `tool:edit` 1300, `tool:glob` 1400, `tool:grep` 1500, `tool:jobs` 1600, `tool:pty` 1700 |
| **Higher-level tools** | `tool:web_search` 2000, `tool:web_fetch` 2100, `tool:lsp` 2200, `tool:session-query` 2300, `tool:goal` 2400, **`tool:cordis` 2500**, `tool:workflow` 2600, **`tool:ralph` 2700**, subagent 2800 |
| **Generated protocol** | `tools:sdk` 5000 |
| **Final-output** | deliverable 9000, `tool:structured_output` 9900 |
| **Runtime contexts** | `SANDBOX_POLICY` **110**, `APPROVAL_POLICY` **115**, `SUBAGENT_DELEGATION` 120 |

**Ini melengkapi D5 §1.2.** Versi lama saya (18 fragmen) adalah **snapshot lebih awal**; versi ini punya lebih banyak entri (`tool:lsp`, `tool:session-query`, `tool:cordis`, `tool:ralph`, `tool:pty`, `team:policy`, `tools:sdk`, `tool:structured_output`).

### 1.4 Jawaban untuk gap plan mode

**Diakui secara eksplisit** dalam bagian Consequences: `[READ]`

> "Bash or PowerShell moves before other per-tool guidance, and previously tied sections acquire deterministic order; **those model-visible changes update request-header snapshots and may invalidate provider prefix reuse from the first moved paragraph**."

**Jadi**: mereka **tahu** perubahan urutan seksi memutus prefix reuse. Itu diterima sebagai biaya dari perbaikan yang lebih penting (determinisme).

**Tapi pertanyaan spesifik saya tetap belum terjawab**: apa yang terjadi kalau `plan:policy` (order 500, 2.506 karakter) muncul/hilang di tengah sesi?

Dari struktur alokasi, `plan:policy` ada di **500**, sebelum semua tool. Kalau ia muncul, prefix dari 500 ke belakang berubah.

`[GAP TETAP]` — tapi sekarang saya tahu itu **bukan karena ketidaktahuan**, melainkan kemungkinan trade-off yang diterima.

### 1.5 Temuan sampingan: `tool:cordis` dan `tool:ralph` terkonfirmasi

Dari tabel alokasi (bukan dari `package.json`): `tool:cordis` order 2500, `tool:ralph` order 2700. **Kedua tool yang saya temukan di D4/D7 dan tandai sebagai "mengejutkan" ternyata punya seksi prompt resmi.**

---

## 2. Compaction: angka konkret akhirnya ada

### 2.1 ADR `after-call-compaction-pressure-and-overflow-recovery`

Status `implemented`, diarsipkan 2026-09-30. `[READ]`

**Ini menjawab gap D5 §8.5 dan D3 §10.3** — kapan compaction dipicu, dan dengan angka berapa.

### 2.2 Default yang terkonfirmasi

> "Common defaults remain **threshold ratio `0.8`**, **retained-history ratio `0.16`**, summarization provider/model `''`, **`maxTokens: 8192`**, **`compactionRetries: 1`**, and **`auto: true`**; optional `modelPolicies` entries override them for an exact provider/model pair." `[READ]`

| Parameter | Nilai | Arti |
|---|---|---|
| `threshold ratio` | **0,8** | compaction dipicu saat konteks mencapai 80% kapasitas |
| `retained-history ratio` | **0,16** | 16% riwayat dipertahankan |
| `maxTokens` (summarizer) | 8192 | output maksimum ringkasan |
| `compactionRetries` | 1 | satu percobaan ulang |
| `maxOverflowRetries` | 1 | satu percobaan untuk overflow |
| `auto` | true | listener otomatis terdaftar |

### 2.3 Alur yang presisi

**Untuk tekanan normal:**
```
agent/pre-step dipanggil
  → compaction-basic membungkusnya
  → baca model routed terakhir dari durable request header
  → ctx.tokenMeter.measure() envelope kanonik + surface saat ini
  → kalau di bawah threshold: lanjut tanpa pruning
  → kalau memenuhi: toolResultPruner menulis ulang hasil besar
  → ukur ulang lewat meter yang sama
  → kalau "safe pressure": LEWATI panggilan model
  → kalau masih: pilih range dan ringkas dari surface yang sudah dipangkas
```

**Poin penting**: *"safe pressure skips the model call"* — kalau pruning saja sudah cukup, compaction tidak memanggil LLM sama sekali. `[READ]`

**Untuk overflow kanonik:**
```
bypass scalar pressure dan retained-token budget
  → prune dulu
  → pilih range head maksimal yang tool-balanced
  → sisakan unit terbaru yang tak bisa dibagi
  → satu percobaan ringkasan yang mengecilkan
```

### 2.4 Prinsip "hanya retry kalau ada kemajuan"

> "The automatic listener snapshots `session.surface.replaceGeneration` and returns `{ kind: 'retry' }` **whenever pruning or summarization increases it**." `[READ]`

Dan: *"A backend returning a result without replacement **cannot authorize retry**."*

**Artinya**: retry hanya terjadi kalau compaction benar-benar mengubah sesuatu. Kalau tidak, error asli dipertahankan.

Ini yang saya tulis di D3 §5.2, tapi sekarang dengan mekanismenya: **`surface.replaceGeneration` sebagai bukti kemajuan**.

### 2.5 Penanganan pembatalan yang sangat teliti

> "If cancellation lands **after assistant tool calls are durable but before all calls dispatch**, the loop records a **synthetic `tool/call` and aborted `tool/result` pair for every undispatched call** before following the normal abort path. The surface therefore **never retains orphaned durable tool calls** merely because cancellation won the race." `[READ]`

**Ini menutup celah yang halus**: kalau pembatalan terjadi di tengah batch tool, sebagian tool call sudah tercatat tapi belum dieksekusi. Tanpa penanganan, riwayat punya tool call tanpa hasil — model bisa bingung.

Solusi: catat pasangan sintetis `tool/call` + `tool/result` aborted.

**Ini kebalikan dari ADR yang ditolak** (D8 §2.1b: jangan buat event sintetis untuk memulihkan turn). Bedanya: di sini event sintetis **mencegah** riwayat tidak valid, bukan **mengarang** kerja yang tidak terjadi.

---

## 3. Tool output: desain `retention`, bukan `truncate`

### 3.1 ADR `tool-result-retention-library`

Status `implemented`, diarsipkan 2026-09-04. `[READ]`

**Masalah:**
> "Several model-facing tools already bound the amount of context they return, but **each one owns a different local mechanism and vocabulary**: bash keeps a tail plus spill files, web search caps source lists, web fetch caps body content, and `glob`/`grep` need an inline first page while keeping **exact omission metadata**."

> "A single `truncate(text)` helper **cannot cover those cases**: item tools need item counts and grouping outside the primitive, while text tools need byte budgets and UTF-8-safe head/tail cuts."

### 3.2 Abstraksi yang benar

> "The shared abstraction the tools need is **retention**, not generic collection. A caller feeds items or text chunks into a bounded object and later receives the **retained content plus exact omission metadata**."

**Dua kelas:**
- `ItemRetainer<T>` — untuk path, grep match, search source. Hanya `head`.
- `TextRetainer` — untuk stdout/stderr, response body. `head`, `tail`, `headTail`, UTF-8 safe.

**Dan tipe kuncinya:**
```typescript
type Omitted =
  | { kind: 'none' }
  | { kind: 'exact'; count: number }
  | { kind: 'unknown' }
```

### 3.3 Mengapa ini penting untuk M2 K4

Rekomendasi saya di M2 K4: "simpan + referensi, append-only". DSH menambahkan dimensi yang tidak saya pikirkan: **metadata kelalaian harus eksak**.

`Omitted = { kind: 'exact', count: N }` — model diberi tahu **berapa banyak** yang dibuang. Bukan "truncated", tapi "truncated, 1.234 item hilang".

**Ini menyelesaikan masalah yang saya sebut di M2 K4**: truncation diam-diam berbahaya karena model tidak tahu ada yang hilang. Dengan `Omitted.exact`, model tahu persis.

### 3.4 Keputusan arsitektural: library, bukan service

> "It is a library of pure classes and functions, **not** a Cordis service or plugin: it takes no `ctx`, **registers nothing**, holds no cross-call state, and emits no events." `[READ]`

Alasan implisit: tidak semua hal perlu menjadi plugin. Ada tempat untuk kode murni.

---

## 4. File context: pemisahan yang lebih bersih

### 4.1 ADR `file-context-as-event-gate`

`[READ]`

**Masalah yang mereka temukan pada desain sendiri:**
> "put `ctx.fileContext` between the model-facing tools and the `ctx.fs` provider: `dsh-tool-fs` injects `fileContext` and routes every `read`/`write`/`edit` through its methods. That makes `fileContext` **in-path and mandatory**. The tool **cannot reach `ctx.fs` without it**."

**Tiga hal yang seharusnya bisa dipisah:**
1. **Apa yang tool lakukan** — resolve path, baca window, tulis. Hanya butuh `ctx.fs`.
2. **Kebijakan kesegaran** — "edit butuh read sebelumnya". Itu kerja `dsh-fs-observation-policy`.
3. **Pencatatan state teramati** — efek samping yang seharusnya **tidak pernah menghalangi** tool berfungsi.

Dan kritiknya:
> "**Because the tool calls `fileContext` methods, removing the policy layer is a breaking change** rather than a graceful loss of an *add-on*. The policy is **load-bearing for the tool to even run**, not an opt-in tightening."

### 4.2 Pelajaran

**Kebijakan yang "load-bearing" adalah tanda desain yang salah.** Kalau menghapus sebuah kebijakan membuat tool tidak bisa berjalan sama sekali, maka kebijakan itu bukan kebijakan — ia bagian dari kode inti yang menyamar.

Bandingkan dengan D2 §2 (seam tiga peran): seam yang benar bisa diganti tanpa mematikan konsumen.

**DSH menemukan pelanggaran prinsipnya sendiri dan memperbaikinya.**

---

## 5. Trajectory: duplikasi yang dihapus

### 5.1 ADR `trajectory-conversation-context-assembly`

`[READ]` (bagian Problem)

**Masalah:**
> "Trajectory maintained an **independent Session History source** and folded the complete loaded Event window into Assistant, Tool, message, Request-header, and Compaction state. Chat already assembled the same Event families through registered Conversation Definitions. The two paths **duplicated business correlation and pagination behavior**, and a Trajectory structural update **copied or rescanned work proportional to the raw Event count** even when one business object changed."

**Dan solusi naif ditolak:**
> "Reusing Chat's final Nodes would not solve the ownership problem. Trajectory needs request lifecycles, running Assistant state, prompt inheritance, Tool schemas, timing records... **Sharing final Node payloads would couple both views to the union of their requirements.**"

### 5.2 Pelajaran

Dua tampilan atas data yang sama bisa berbagi **sumber** tanpa berbagi **payload akhir**. Yang di-share adalah Event, bukan Node.

Ini konsisten dengan D6: log peristiwa adalah sumber, proyeksi adalah turunan.

---

## 6. Rekapitulasi: sepuluh ADR, sepuluh pelajaran

| ADR | Pelajaran |
|---|---|
| sparse-prompt-orders | Urutan eksplisit, jarak 10, tie-breaker nama |
| after-call-compaction | Retry hanya kalau `replaceGeneration` naik |
| tool-result-retention | `Omitted.exact`, bukan "truncated" |
| file-context-as-event-gate | Kebijakan tidak boleh load-bearing |
| trajectory-assembly | Share Event, bukan Node |
| (dari D8) step-boundaries | "Bisa disimpulkan" ≠ "tercatat" |
| (dari D8) truncate-turns | Jangan buang kerja nyata |
| (dari D8) timer-promises | Implementasi bisa memalsukan premis |
| (dari D9) prompt-assembly | Satu titik untuk prompt + tools |
| (dari D9) recallable-compaction | Index dan working memory harus dipisah |

---

## 7. Anti-hipotesis

### 7.1 Apakah 185 ADR arsip berisi lebih banyak lagi?

**Ya, hampir pasti.** Saya hanya membaca **8 dari 185**, dipilih dengan filter kata kunci. Yang tersisa mayoritas UI/web/desktop — tapi filter kata kunci bisa melewatkan yang relevan.

**Risiko**: ada ADR dengan judul tidak mengandung kata kunci metode, tapi isinya krusial.

### 7.2 Apakah ADR arsip masih berlaku?

**Tidak selalu.** Status `archived` berarti keputusan itu **sudah tidak aktif**. Yang saya kutip adalah **pelajarannya**, bukan aturan yang berlaku sekarang.

Contoh: tabel alokasi order di §1.3 mungkin sudah berubah sejak 2026-09-04.

**Verifikasi yang diperlukan**: cek `SECTION_ORDERS` di kode sekarang, bukan di ADR.

### 7.3 Apakah "threshold ratio 0,8" masih default?

Dari ADR 2026-07-10, diarsipkan 2026-09-30. Mungkin sudah berubah. `[BELUM DIVERIFIKASI]`

### 7.4 Apakah gap plan mode benar-benar tidak terjawab?

**Bantahan**: mungkin ada ADR spesifik tentang plan mode yang tidak saya temukan.
**Tanggapan**: **Kemungkinan besar.** Saya tidak mencari dengan kata kunci "plan". `[GAP]`

---

## 8. Gap

1. **185 ADR arsip** — 8 dibaca, 177 belum.
2. **ADR spesifik plan mode** — belum dicari.
3. **Verifikasi tabel order ke kode sekarang**, bukan ADR yang mungkin usang.
4. **`proposed/` dan `implemented/`** — masing-masing 6 subdirektori, baru sebagian dibaca.
5. **Apakah `recallable-compaction` masih proposed** setelah 4 bulan.

---

## 9. Sumber

1. `raw/dsh/adr/arch/2026-08-25-sparse-first-party-prompt-section-orders.md` `[READ]`
2. `raw/dsh/adr/arch/2026-07-10-after-call-compaction-pressure-and-overflow-recovery.md` `[READ]`
3. `raw/dsh/adr/arch/2026-07-06-tool-result-retention-library.md` `[READ]`
4. `raw/dsh/adr/arch/2026-06-26-file-context-as-event-gate.md` `[READ]`
5. `raw/dsh/adr/arch/2026-08-11-trajectory-conversation-context-assembly.md` `[READ]`
6. `raw/dsh/adr/arch/2026-07-20-canonical-tool-output-contract.md` `[READ problem]`
7. `raw/dsh/adr/arch/2026-07-16-explicit-turn-cancellation.md` `[INVENTORIED]`
8. `raw/dsh/adr/arch/2026-07-15-replay-token-meter-service.md` `[INVENTORIED]`
9. D5, D8, D9 — koreksi sebelumnya. `[internal]`
