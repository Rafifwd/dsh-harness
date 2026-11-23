# D5 — Konteks & Compaction di DeepSeek Harness

> Lapisan 5 dari 7 — **inti dari yang Anda tanyakan**. Ditulis 8 November 2026.
> Tujuan: memahami bagaimana DSH menjaga prefix stabil dan bagaimana ia memadatkan riwayat.

---

> ## ⚠ DUA KOREKSI dari ADR (lihat `D9-adr-kunci.md`)
>
> **1. Tool schemas adalah bagian assembly yang sama.** Saya menulis seolah system prompt dan tool list adalah dua hal terpisah. Bukan. ADR `2026-06-11-tool-schemas-in-prompt-assembly.md` (implemented): `PromptAssembly { sections, tools }` — system-prompt service mengumpulkan **keduanya**, dan `system-prompt/assemble` adalah **satu titik intersepsi untuk semua yang diberitahukan ke model di awal**. Tool filtering (ToolSearch/progressive disclosure) adalah **assembly rewrite**, sama seperti edit prompt.
>
> **2. Compaction dasar TIDAK cache-aware untuk pass berulang.** Saya menyimpulkan cache-safe forking menyelesaikan masalah. Ia menyelesaikannya **untuk satu panggilan compaction**, tapi ADR `2026-07-06-recallable-compaction.md` menyatakan: *"the head checkpoint is rewritten every pass, so the request prefix takes a **full prompt-cache miss each time**"*. Baseline-nya masih **position-zero miss**.
>
> Ini **kontradiksi** dengan pujian cache-stability DSH: mungkin klaim 1% break-per-turn hanya berlaku untuk sesi yang tidak melakukan compaction berulang.

---

## 1. Susunan system prompt

### 1.1 Mekanisme

Metadata dari `raw/lens/deepseek-harness.system_prompt.json`: `[READ]`

> "dsh-system-prompt sorts registered sections by their **SECTION_ORDERS position** and joins non-empty ones with blank lines. Order: harness identity (-1000), the deployment persona prefix (0; the standard preset's dsh-persona row shadows it), the plan policy (500, only while plan mode is on), then **one short section per mounted tool** (bash 1000, read 1100, write 1200, edit 1300, glob 1400, grep 1500, jobs 1600, web_search 2000, web_fetch 2100, goal 2400, workflow 2600, subagent 2800), and the persona suffix (10200, empty by default). `{{model}}` is interpolated at render time."

### 1.2 Tabel urutan

| Order | Section | Berubah kapan |
|---|---|---|
| -1000 | Harness identity | tetap |
| 0 | Persona prefix | per preset |
| **500** | **Plan policy** | **hanya saat plan mode aktif** |
| 1000 | tool:bash | saat tool ter-mount |
| 1100 | tool:read | idem |
| 1200 | tool:write | idem |
| 1300 | tool:edit | idem |
| 1400 | tool:glob | idem |
| 1500 | tool:grep | idem |
| 1600 | tool:jobs | idem |
| 2000 | tool:web_search | idem |
| 2100 | tool:web_fetch | idem |
| 2400 | tool:goal | idem |
| 2600 | tool:workflow | idem |
| 2800 | tool:subagent | idem |
| 10200 | Persona suffix | default kosong |

**18 fragmen, 2.276 token.** `[READ]`

### 1.3 Mengapa ini penting

Urutan numerik eksplisit berarti urutan **tidak bergantung pada urutan mount plugin**. Kalau plugin tool A dimuat sebelum B atau sesudahnya, output tetap sama.

Ini langsung menjawab insiden nyata di Codex: *"our initial support for MCP tools introduced a bug where we failed to enumerate the tools in a consistent order, causing cache misses."* `[READ]`

DSH mencegahnya **secara arsitektural**, bukan dengan hati-hati.

### 1.4 ⚠ Masalah yang saya temukan

**Plan policy ada di order 500, sebesar 2.506 karakter.**

Artinya: kalau user mengaktifkan plan mode **di tengah sesi**, fragmen 2.506 karakter itu **muncul** di posisi 500 — sebelum 11 seksi tool. Itu memutus cache dari titik 500 ke belakang.

Saya **belum menemukan** mekanisme yang mengatasinya di dokumentasi yang saya baca. Ini pertanyaan terbuka:

- Apakah DSH memaksa plan mode hanya di awal sesi?
- Atau apakah ia menerima cache break itu sebagai trade-off?
- Atau ada mekanisme lain yang belum saya temukan?

**TERJAWAB (lihat `D11-plan-mode-terjawab.md`)**: plan mode adalah **session mode** yang tercatat sebagai `mode/set` event di log, bukan toggle di prompt. Saat transisi, yang berubah **hanya seksi prompt** — **tool catalog tetap byte-identical** karena `exit_plan_mode` selalu terdaftar di semua mode.

Kutipan ADR-nya: *"A mode transition changes the system prompt at order 50 [sekarang 500], so **the cache path from that point onward changes**, but the **tool schemas and Code Mode SDK no longer churn**."*

**Jadi cache break itu diterima secara sadar**, sebagai harga untuk menghindari kerusakan yang lebih besar (churn tool catalog).

---

## 2. Fakta volatil TIDAK masuk system prompt

Ini temuan paling penting untuk cache-stability. `[READ]`

> "**Volatile facts such as working directory, sandbox and approval policy, and subagent depth are not in this prompt. They go into a separate user-role 'Current runtime context' snapshot**, shown at the end along with the AGENTS.md baseline message format."

### 2.1 Anatomi pesan

Dari 18 fragmen, tiga terakhir adalah **pesan user-role terpisah**, bukan bagian system prompt:

| Fragmen | Label | Isi |
|---|---|---|
| 16 | Runtime-context snapshot framing | pembungkus pesan |
| 17 | Approval-policy runtime context sentences | kebijakan izin |
| 18 | AGENTS.md/CLAUDE.md baseline framing | `<system-reminder>` |

### 2.2 Pembungkusnya punya semantik "supersede"

`[READ]`

```typescript
export function joinContextSections(sections: readonly ContextSection[]): string {
  const body = sections.map(section => section.text).join('\n\n')
  if (body.length === 0) return ''
  return `Current runtime context. This snapshot supersedes earlier runtime-context snapshots.\n\n${body}`
}
```

**Tiga hal yang dilakukan kalimat itu:**
1. Memberi tahu model bahwa ini snapshot, bukan riwayat
2. Menyatakan bahwa ia **menggantikan** snapshot sebelumnya (bukan menumpuk)
3. Membuat model tidak merujuk snapshot lama

Ini menyelesaikan masalah yang tidak saya lihat dipecahkan harness lain: **bagaimana memberi tahu model bahwa konteks runtime sudah berubah tanpa mengedit system prompt.**

### 2.3 Konvergensi tiga sumber

| Harness/sumber | Mekanisme |
|---|---|
| **DeepSeek Harness** | pesan `user` "Current runtime context" di akhir, dengan penanda supersede |
| **Claude Code** | tag `<system-reminder>` di pesan user atau tool result berikutnya |
| **Neuralwatt** (rekomendasi) | "keep timestamps out of the system prompt", taruh di suffix |

**Tiga sumber berbeda, satu pola, tanpa saling merujuk.** Ini bukan kebetulan — ini prinsip.

---

## 3. Compaction

### 3.1 Prompt compaction asli

`[READ]` dari `raw/lens/deepseek-harness.compaction_prompt.json` (686 token, 3 fragmen).

**Komentar di kode sumbernya menjawab pertanyaan saya sebelum saya bertanya:**

```typescript
/**
 * The summarization directive, delivered as the FINAL user message after the
 * replayed conversation rather than as a distinct summarizer system prompt.
 * Keeping the conversation's own system prompt, tools, and message prefix in
 * front of it makes the auxiliary call a genuine prefix of the last routed
 * request, so the provider's KV cache is reused instead of invalidated.
 */
```

**Ini adalah cache-safe forking, dinyatakan secara eksplisit di kode.**

### 3.2 Bandingkan dengan Claude Code

Claude Code (blog, paket D2 §1.8): `[READ]`

> "When we run compaction, we use the *exact same* system prompt, user context, system context, and tool definitions as the parent conversation. We prepend the parent's conversation messages, then append the compaction prompt as a new user message at the end."

**DSH:** *"delivered as the FINAL user message after the replayed conversation rather than as a distinct summarizer system prompt."*

**Identik.** Dua vendor, dua implementasi independen, satu pola.

Dan komentar DSH menjelaskan **mengapa**: *"makes the auxiliary call a genuine prefix of the last routed request, so the provider's KV cache is reused instead of invalidated."*

### 3.3 Struktur output: checkpoint, bukan ringkasan

`[READ]`

```typescript
const SUMMARY_OPEN_TAG = '<compacted-summary>'
const SUMMARY_CLOSE_TAG = '</compacted-summary>'
```

Dan framing yang membungkusnya:

```
CHECKPOINT_PREAMBLE =
  'This is an automatically generated checkpoint condensing an earlier span
   of the conversation to free up context. Treat the captured context as
   established background and build on it without restating it. Continue the
   task directly from the messages that follow, without acknowledging this
   checkpoint.'
```

**Tiga instruksi dalam satu paragraf:**
1. "Treat the captured context as established background" — jangan ragukan
2. "build on it without restating it" — jangan ulangi
3. "without acknowledging this checkpoint" — jangan sebut bahwa ini ringkasan

**Nomor 3 adalah yang halus.** Model yang mengucapkan "berdasarkan ringkasan sebelumnya..." membuang token dan merusak ilusi kontinuitas.

### 3.4 Instruksi compaction

`[READ]`

> "You are now acting as a **compaction engine** for this AI coding assistant. Condense the conversation ABOVE into a **structured checkpoint** that lets another model resume the work with no loss of essential context.
>
> Output EXACTLY the Markdown structure below: **keep every section, in order**."

**Dua hal yang penting:**
- "compaction engine" — memberi tahu model bahwa ini peran berbeda, bukan tugas normal
- "keep every section, in order" — struktur dikunci, mencegah model mengarang format

---

## 4. Dua plugin compaction terpisah

DSH punya dua paket: `compaction-basic` dan `compaction-tool-result-pruner`. `[READ]` (dari `package.json`)

Dari tabel capability-seams:

> "`ctx.toolResultPruner`: Rewrites **oversized current tool results** through **replayable single-node surface replacements** before summary compaction." `[READ]`

### 4.1 Artinya

Sebelum melakukan compaction penuh (yang merusak prefix), DSH punya **lapis pertama**: memangkas tool result yang kebesaran.

Dan kuncinya: **"replayable single-node surface replacements"**. Ini bukan menghapus — ini **mengganti** satu node dengan versi yang bisa diputar ulang.

Bandingkan dengan yang dilakukan omp (Neuralwatt): mengganti file lama dengan `[Superseded by a newer read of this file]`, yang **memutus cache 37,7%**. `[READ]`

DSH tampaknya melakukan hal serupa tapi dengan mekanisme yang bisa direplay. **Apakah itu mempertahankan cache? Belum jelas.** `[GAP]`

### 4.2 Perbandingan urutan

| Harness | Urutan |
|---|---|
| **DSH** | prune tool result → baru compaction penuh |
| **Claude Code** | tool result clearing adalah *"the safest lightest touch form of compaction"* `[READ]` |
| **omp** | ganti file lama dengan penanda (memutus cache) `[READ]` |

**DSH dan Claude Code sepakat secara prinsip**: pangkas yang besar dulu, ringkas kemudian.

---

## 5. Token metering

Dari capability-seams: `[READ]`

> "`ctx.tokenMeter`: Owns isolated **per-session replay folds**; pressure consumers share **immutable revisioned measurements**."

**Artinya**: token diukur per sesi, dan pengukuran itu **immutable + versioned**. Compaction membaca pengukuran yang stabil, bukan menghitung ulang.

Kenapa penting: kalau pengukuran bisa berubah saat dibaca, keputusan compaction bisa tidak konsisten.

---

## 6. Jawaban atas pertanyaan rencana

| Pertanyaan (PLAN-v2 §3.3) | Jawaban |
|---|---|
| Bagaimana DSH mencapai cache-stability? | **Dua mekanisme**: (a) `SECTION_ORDERS` numerik, (b) fakta volatil ke pesan user di akhir |
| Bagaimana compaction-nya berbeda? | **Dua lapis**: prune tool result dulu, baru compaction penuh; compaction memakai cache-safe forking |
| Apakah system prompt 18 fragmen prefix-stabil? | **Ya secara desain** — urutan numerik. ⚠ **Kecuali plan mode** (order 500) yang muncul/hilang |
| Bagaimana token diukur? | `ctx.tokenMeter` per sesi, immutable + versioned |

---

## 7. Anti-hipotesis

### 7.1 Apakah DSH benar-benar cache-stabil? Neuralwatt bilang 1% break.

**Bantahan**: Neuralwatt juga bilang *"about half of deepseek-harness's lead comes from users who run very long sessions"* — jadi angka 1% sebagian beban kerja.
**Tanggapan**: **Benar.** Tapi break-per-turn 1% vs 3% (OpenCode/Pi) masih selisih 3x, dan mekanisme di atas **menjelaskan** sebagiannya. Yang tidak bisa dipisahkan: berapa dari 1% itu desain vs beban kerja. `[GAP]`

### 7.2 Apakah "supersedes" itu benar-benar bekerja?

**Bantahan**: model bisa saja tetap merujuk snapshot lama.
**Tanggapan**: **Tidak diuji.** Ini klaim desain. Tidak ada eksperimen yang mengukur apakah model menghormati kalimat supersede.

### 7.3 Apakah plan mode benar-benar merusak cache?

**Bantahan**: mungkin DSH menahan plan mode di awal sesi.
**Tanggapan**: **Belum diverifikasi.** Saya menemukan risikonya dari struktur prompt, bukan dari pengamatan perilaku. Perlu dicek ke kode `plan-mode` atau dengan menjalankan DSH. `[GAP]`

### 7.4 Apakah compaction DSH lebih baik dari Claude Code?

**Bantahan**: prompt lebih pendek (686 vs ~1.000+ token) belum tentu lebih baik.
**Tanggapan**: **Tidak ada perbandingan.** Keduanya memakai pola yang sama. Bedanya DSH punya lapis prune terpisah; Claude Code menyebut tool-result clearing sebagai fitur API. Tidak jelas mana lebih efektif.

---

## 8. Gap

1. **Plan mode vs cache** — apakah fragmen 500 memutus cache, dan bagaimana DSH mengatasinya.
2. **`replayable single-node surface replacements`** — apakah mempertahankan cache? Mekanismenya belum dijelaskan.
3. **Apakah "supersedes" bekerja** — tidak ada pengujian.
4. **Angka break-per-turn DSH** — hanya dari Neuralwatt, tidak diverifikasi independen.
5. **Threshold compaction** — kapan DSH memutuskan untuk compact? Belum ditemukan di docs yang dibaca.

---

## 9. Sumber

1. `raw/lens/deepseek-harness.system_prompt.json` — 18 fragmen + metadata `SECTION_ORDERS`. `[READ]`
2. `raw/lens/deepseek-harness.compaction_prompt.json` — 3 fragmen + komentar kode. `[READ]`
3. `raw/dsh/docs/architecture.md` — capability seams, turn flow. `[READ]`
4. `raw/dsh/docs/capability-seams.md` — `ctx.tokenMeter`, `ctx.toolResultPruner`, `ctx.compaction`. `[READ]`
5. Claude Code — prompt caching is everything. `[READ]`
6. Neuralwatt — Why harnesses matter. `[READ]`
7. OpenAI — Unrolling the Codex agent loop (insiden urutan tool). `[READ]`
