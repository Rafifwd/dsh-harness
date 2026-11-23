# D9 — ADR Kunci: Dua Temuan yang Mengubah D5

> Lapisan 9. Ditulis 8 November 2026.
> Sumber: ADR di `.agents/notes/` (`proposed/`, `implemented/`, `archived/`), diunduh ke `raw/dsh/adr/key/`.

---

## Ringkasan: dua koreksi penting

| Temuan | Mengubah apa |
|---|---|
| **Tool schemas adalah bagian dari prompt assembly** | D5 §1 — saya mengira system prompt dan tool list adalah dua hal terpisah |
| **Compaction dasar TIDAK cache-aware** | D5 §3 — saya menyimpulkan DSH sudah menyelesaikan masalah cache compaction. Ia belum |

---

## 1. Temuan 1: `PromptAssembly { sections, tools }`

### 1.1 Yang saya lewatkan

Di D5 saya menulis bahwa system prompt punya 12 seksi tool dengan order numerik, dan menyimpulkan itu adalah mekanisme cache-stability.

**Itu hanya separuh.** Tool schema **juga** bagian dari assembly yang sama.

### 1.2 ADR-nya

`2026-06-11-tool-schemas-in-prompt-assembly.md`, status `implemented`, diarsipkan 2026-07-27. `[READ]`

**Masalah:**
> "On the wire, tool schemas travel in a dedicated `tools` field of the model request, not in prompt text. Architecturally, though, '**what the model is told it can do**' is one coherent concern: prompt sections and the tool list are assembled from the same plugin contributions and consumed at the same moment."

**Keputusan:**
> "`PromptAssembly { sections, tools }`: the system-prompt service collects ordered text sections **AND** tool schemas (the tool registry auto-contributes a provider). The loop consumes **one assembly per step**; adapters map `sections` to the provider's system slot and `tools` to the wire `tools` field."

**Dan yang paling penting:**
> "The `system-prompt/assemble` waterfall is therefore a **single interception point for everything the model is told up front** — tool filtering (ToolSearch / progressive disclosure) is an **assembly rewrite, same as prompt edits**."

### 1.3 Mengapa ini penting

**Ini langsung menjawab gap D5 §1.4** — masalah plan mode yang memutus cache.

Kalau plan mode ingin mengubah prompt **dan** tool list, ia melakukannya di **satu listener**, pada **satu assembly**.

Dan konsekuensi yang mereka akui:

> "**Slight conceptual surprise** (schemas in a 'prompt' service) is documented here and in the package README."

Mereka **tahu** ini terasa aneh, dan mendokumentasikannya.

### 1.4 Alternatif yang ditolak

> "**The loop queries the tool registry separately from the prompt service** — splits one coherent concern across two seams, and every interception that wants to shape 'what the model is told' (tool filtering, plan mode) would need **two listeners on two surfaces** instead of one assembly rewrite."

**Ini kritik terhadap pendekatan yang paling umum.** Kebanyakan harness punya tool registry dan prompt builder terpisah. DSH menggabungkannya karena alasan koherensi.

### 1.5 Apakah ini menyelesaikan masalah cache plan mode?

**Sebagian.** Kalau plan mode mengubah tool list **dan** prompt section, perubahan itu terjadi di satu tempat — tapi **masih mengubah prefix**.

`[GAP TETAP]`: struktur `PromptAssembly` tidak menghilangkan cache break; ia hanya membuatnya **konsisten** (satu titik, bukan dua).

---

## 2. Temuan 2: Compaction dasar TIDAK cache-aware

### 2.1 Koreksi terhadap D5 §3

Di D5 saya menyimpulkan DSH memakai cache-safe forking dan itu menyelesaikan masalah cache compaction.

**Benar bahwa ia memakai cache-safe forking** — komentar di kode membuktikannya.

**Tapi ada masalah lebih besar yang tidak saya lihat.** Dari ADR `2026-07-06-recallable-compaction.md` (status: **proposed**, belum diimplementasi): `[READ]`

> "Compaction is **irreversible** from the model's current context. The summary the model sees carries **no reference to what it shadows**... and **no tool lets the model read a shadowed span back**. Whatever the summarizer drops is unavailable to the model, **even though the append-only log holds every byte**."

> "**Repeated compaction compounds this: the head checkpoint is rewritten every pass, so the request prefix takes a full prompt-cache miss each time**, and earlier summaries are re-summarized generation after generation."

### 2.2 Ini masalah yang jauh lebih besar

| Masalah | Detail |
|---|---|
| **Tidak bisa dibatalkan** | Ringkasan tidak punya referensi ke aslinya |
| **Cache miss setiap pass** | Head checkpoint ditulis ulang → prefix berubah dari posisi 0 |
| **Re-summarization berulang** | Ringkasan lama diringkas lagi, generasi demi generasi |
| **Log punya semua byte** | Tapi model tidak bisa mengaksesnya |

### 2.3 Diagnosis akar

> "The root cause is **one artifact playing two conflicting roles**. An **index** wants to be frozen, chronological, and cheap; the model's **working memory** wants a global view, re-prioritization, and mutability. **A single summary can be neither well.**"

Ini diagnosis yang tajam. Satu ringkasan dipaksa menjadi dua hal yang bertentangan:
- **Index** — harus beku, kronologis, murah
- **Working memory** — harus global, bisa direprioritaskan, bisa diubah

### 2.4 Solusi yang diusulkan

**Pisahkan menjadi dua kelas:**

**A. Index checkpoint (beku)**
- Riwayat basi dipecah jadi chunk deterministik
- Setiap chunk → **stub** ~100–200 token:
  - 2–3 baris tentang apa yang terjadi
  - Baris keyword dari anchor literal langka (string error persis, nilai, config key)
  - Footer yang **dirakit kode**, bukan model:
    ```
    [checkpoint c<summarySeq>: shadows conversation span #<start>–#<end>;
     originals retrievable via history_read]
    ```
- **Stub yang sudah di-commit tidak pernah ditulis ulang** dan tidak pernah masuk region compaction berikutnya

**B. State checkpoint (bisa diubah)**
- Satu dokumen working memory
- Ditulis ulang tiap pass dari state sebelumnya + konten baru
- Berisi keputusan, state saat ini, constraint, langkah berikutnya

**C. Tool recall**
- `history_read(checkpoint, offset?)` — render span yang di-shadow
- `history_search(query, checkpoint?, limit?)` — scan literal

### 2.5 Arsitektur prefix yang dihasilkan

```
[system][stubs…][state][tail]
```

Dan **ini** yang menyelesaikan cache:

> "Frozen stubs are **byte-stable across passes**, so the miss begins at the token replacing the previous state checkpoint and stays **O(new chunks + state + tail)** — instead of the baseline's **position-zero miss**."

**Baseline**: setiap compaction = cache miss dari posisi 0.
**Recallable**: cache miss hanya di titik state checkpoint berubah.

### 2.6 Angka biaya yang mereka akui

> "**Per-pass summarize input is roughly twice the baseline input** plus an m·S background term... and the design **pays off with session length**."

Jujur: dua kali lebih mahal per pass, tapi menang pada sesi panjang.

### 2.7 Risiko yang mereka akui

> "**Recall is a learned behavior**: untrained models will under-use it"
>
> "**Unknown unknowns remain**: a detail absent from summaries and keywords draws no recall. Recall converts 'unreachable even when suspected' into 'reachable when suspected'."
>
> "**The stub directory occupies attention**: dozens of stable index cards per request may dilute focus"

Yang kedua adalah batasan mendasar: recall menyelesaikan "tidak bisa diakses meski dicurigai", bukan "tidak tahu bahwa ada yang hilang".

---

## 3. Alternatif yang mereka tolak — dan mengapa itu informatif

ADR ini punya 13 alternatif yang ditolak. Yang paling relevan: `[READ]`

| Alternatif | Alasan ditolak |
|---|---|
| **All-frozen full-size summaries, no state checkpoint** | "unbounded permanent-prefix growth, self-accelerating toward thrashing, with nothing left to re-prioritize" |
| **Pure stubs, no state checkpoint** | "presumes the model knows what it is missing; fails on unknown unknowns" |
| **LLM aging/consolidation of frozen chunks** | "summary-of-summary loss and frozen-prefix churn" |
| **Full prefix as chunk-summarizer input** | "**O(N²)**; the state document gives the same background at O(state)" |
| **One summarize call emitting all outputs** | "the summarize path has **no structured-output enforcement**; parsing one free-text response apart is the fragile boundary the fail-closed design avoids" |
| **Model-authored pointers** | "pointers must be exact; deterministic assembly is" |
| **FTS/vector index sidecar** | superseded oleh event-read policy |
| **Semantic search fallback** | "an LLM or embedding call there **breaks keyless replay determinism**; recall stays a **pure function of the log**" |
| **Raw events instead of rendered transcript** | "leaks log-only vocabulary and chunk noise; **the model reads what a model once saw**" |
| **Doing nothing (resume/fork as recovery)** | "it makes recovery **a human act**" |

### 3.1 Pola yang muncul

- **Determinisme di atas kepintaran**: pointer dirakit kode, bukan model; recall tanpa embedding
- **Fail-closed**: satu panggilan gagal → stub pointer saja, pass lanjut
- **Replay sebagai invariant**: "recall stays a pure function of the log"

### 3.2 Yang paling mengejutkan

> "**Doing nothing (resume/fork as recovery)** — rejected: it makes recovery **a human act**."

Ini kritik terhadap pola yang **direkomendasikan** di banyak tempat (termasuk M3 saya yang menyarankan sesi baru). Untuk DSH, "mulai sesi baru" bukan solusi — itu menyerahkan pemulihan ke manusia.

---

## 4. ADR lain yang dibaca

### 4.1 `turn-enclosure-invariant` (archived, 2026-06-15)

`[READ]` — Menetapkan bahwa semua event step-scoped harus berada dalam satu turn yang terbuka. Ini yang membuat `step/start`/`step/end` masuk akal (D8 §2.1a).

### 4.2 `pre-tool-input-rewrite` (proposed, 2026-06-30)

`[READ]` — Proposal untuk membiarkan hook menulis ulang argumen tool **sebelum** eksekusi. Belum diputuskan.

**Relevansi**: ini akan menambah titik intervensi keempat di pipeline tool (D4 §1), setelah `pre-execute`, `guards`, dan `approval`.

### 4.3 `capability-seams` (implemented, 2026-06-13)

`[READ]` — Keputusan asal yang mendefinisikan seam tiga peran (D2 §2).

---

## 5. Koreksi untuk D5

| Klaim D5 | Koreksi |
|---|---|
| §1 "system prompt 18 fragmen dengan SECTION_ORDERS" | **Benar, tapi tidak lengkap.** Tool schemas adalah bagian assembly yang sama (`PromptAssembly { sections, tools }`) |
| §3 "compaction memakai cache-safe forking, selesai" | **Benar untuk satu panggilan compaction, salah untuk compaction berulang.** Head checkpoint ditulis ulang setiap pass → cache miss dari posisi 0 |
| §3.4 "tool-result pruner adalah lapis pertama" | **Benar**, dan ADR recallable mengonfirmasi ini masih bagian dari desain ke depan |

---

## 6. Anti-hipotesis

### 6.1 Apakah recallable-compaction sudah diimplementasi?

**Tidak.** Status `proposed`. `[READ]`

Jadi semua penilaian di §2 adalah **desain**, bukan **perilaku terukur**. Klaim "cache miss turun ke O(new chunks + state + tail)" adalah **prediksi**, bukan hasil.

### 6.2 Apakah DSH saat ini memakai `compaction-basic`?

Ya — dan `compaction-basic` punya masalah yang ADR itu jelaskan: cache miss dari posisi 0 setiap pass.

**Ini berarti** klaim Neuralwatt bahwa DSH cache-stabil (1% break per turn) **mungkin hanya berlaku untuk sesi yang tidak melakukan compaction berulang**.

`[KONTRADIKSI]`: DSH dipuji karena cache-stability, tapi desain compaction-nya saat ini tidak cache-aware menurut ADR mereka sendiri.

### 6.3 Apakah `PromptAssembly` menyelesaikan masalah plan mode?

**Tidak sepenuhnya.** Ia menyatukan titik perubahan, tapi perubahan tetap mengubah prefix. `[GAP TETAP]`

### 6.4 Apakah ADR proposed ini akan diterima?

**Tidak diketahui.** Status `proposed` bisa berarti sedang dikerjakan, ditunda, atau ditinggalkan. Tanggalnya 2026-07-06 — empat bulan sebelum tulisan ini.

`[GAP]`

---

## 7. Gap yang tersisa

1. **185 ADR di `archived/`** — belum dibaca. Kemungkinan berisi keputusan penting yang diganti.
2. **`proposed/`** — 6 subdirektori, hanya 2 dibaca (recallable-compaction, session-projection).
3. **`implemented/`** — 6 subdirektori, hanya 1 dibaca (capability-seams).
4. **Apakah recallable-compaction sedang dikerjakan** — tidak diketahui.
5. **Bench hasil compaction-basic vs recallable** — disebut di acceptance criteria tapi belum ada.

---

## 8. Sumber

1. `raw/dsh/adr/key/2026-06-11-tool-schemas-in-prompt-assembly.md` — `implemented`, diarsipkan. `[READ]`
2. `raw/dsh/adr/key/2026-07-06-recallable-compaction.md` — `proposed`, 16.541 byte. `[READ]`
3. `raw/dsh/adr/key/2026-06-15-turn-enclosure-invariant.md` — `archived`. `[READ]`
4. `raw/dsh/adr/key/2026-06-30-pre-tool-input-rewrite.md` — `proposed`. `[READ]`
5. `raw/dsh/adr/key/2026-06-13-capability-seams.md` — `implemented`. `[READ]`
6. `raw/dsh/adr/key/2026-07-27-session-projection-and-command-log.md` — `proposed`. `[READ status]`
7. D5 — konteks & compaction. `[internal]`
8. D8 — ADR ditolak. `[internal]`
