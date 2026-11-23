# D1 — Fondasi Formal DeepSeek Harness: Cordis

> Lapisan 1 dari 7. Ditulis 8 November 2026.
> Tujuan: memahami **mengapa DSH dibangun seperti itu**, sebelum melihat apa yang dibangun.

---

## 1. Masalah yang ingin diselesaikan

Paper Cordis membuka dengan masalah yang sangat spesifik: `[READ]`

> "Modern software -- from plugin systems to **self-evolving agent harnesses** -- increasingly requires dynamic composition, yet its formal foundations remain underdeveloped."

Dan dua dimensi yang mereka identifikasi:

> "**temporal composability**, the ability to **completely revert a component's side effects upon removal**, and **spatial composability**, the ability to **declare and reactively manage inter-component dependencies**."

### 1.1 Mengapa ini relevan untuk harness, bukan hanya framework plugin

Harness agen adalah sistem yang **terus berubah saat berjalan**:

- Tool ditambah/dihapus (MCP connect/disconnect)
- Skill dimuat
- Subagen di-spawn dan selesai
- Plugin di-hot-reload
- Kebijakan izin berubah

Kalau setiap perubahan meninggalkan **jejak yang tidak bisa dibatalkan**, sistem akan merusak dirinya sendiri setelah beberapa jam. Itu bukan hipotesis — itu yang terjadi pada harness yang menambah tool mid-session dan memutus cache (M2 K2).

Cordis menjawab: **setiap registrasi harus punya invers.**

---

## 2. Dua mekanisme inti

### 2.1 Revertible effects (temporal)

> "we formalize **revertible effects**, in which every context transformation carries an inverse that the runtime holds, establishing temporal composability local to one component." `[READ]`

**Arti praktis**: ketika plugin mendaftarkan sesuatu (prompt section, tool schema, listener), pendaftaran itu adalah **efek yang bisa dibatalkan**. Saat plugin di-unload, efeknya **dibersihkan otomatis**.

Dari Cordis primer DSH: `[READ]`

> "Registrations are reversible effects. Prompt sections, tool schemas, adapters, providers, and listeners are installed through `ctx.effect()` or `ctx.on()` so reload and teardown unwind them predictably."

Dan aturan operasionalnya:

> "Every registration should have a disposer... If teardown order matters, keep the related work in one effect so disposal unwinds in the intended sequence."

**Konsekuensi untuk harness**: menambah tool tidak perlu "membersihkan secara manual". Unload plugin → tool hilang → schema kembali seperti semula → **prefix kembali ke keadaan sebelumnya**.

### 2.2 Reactive coeffects (spatial)

> "we formalize **reactive coeffects**, in which every context change is **classified against a component's coeffect specification** to drive its **activation and deactivation**." `[READ]`

**Arti praktis**: plugin mendeklarasikan **apa yang ia butuhkan**. Ketika kebutuhan itu terpenuhi, plugin aktif. Ketika hilang, plugin nonaktif. Tidak ada urutan boot manual.

Dari primer: `[READ]`

> "**Declare service dependency via `inject`.** A plugin that names required services waits until those services exist, so **load order is expressed through service requirements rather than manual boot sequencing**."

**Konsekuensi**: registry tool bisa memuat plugin tool baru tanpa tahu urutan. Yang mengatur adalah deklarasi dependensi.

### 2.3 Penyatuan

> "We then **unify the effect context and the coeffect context into a single context type** and mediate every effect and coeffect through it, yielding a discipline we call the **context paradigm**." `[READ]`

Dan klaim matematisnya:

> "the mediation induces an **observational equivalence** up to which the effects of distinct components interleave **without disturbing one another**." `[READ]`

Ini adalah klaim formal, bukan slogan: dua komponen yang berjalan berselang-seling bisa dianggap ekuivalen secara observasi dengan versi serialnya.

---

## 3. Lima ide Cordis (dari primer DSH)

Ini versi operasional yang dipakai DSH. `[READ]` (`raw/dsh/docs/cordis-primer.md`)

| Ide | Rumusan |
|---|---|
| **Plugin = Service** | objek yang mengimplementasi `Service`; bisa fungsi dengan `inject` + `apply(ctx)`, bisa subclass |
| **Context = repositori service** | service mengambil `ctx.<key>` stabil seperti `ctx.tools`, `ctx.llm`, `ctx.sessions` |
| **Dependensi via `inject`** | plugin menunggu sampai service yang dibutuhkan ada |
| **Typed events** | deklarasi nama event lewat TypeScript declaration merging |
| **Registrasi = efek reversible** | lewat `ctx.effect()` atau `ctx.on()` |

---

## 4. Lima mode dispatch event — dan implikasinya

Ini bagian teknis yang paling berguna untuk memahami arsitektur DSH. `[READ]`

| Mode | Di-await? | Urutan | Nilai kembali? |
|---|---|---|---|
| `emit` | Tidak | urutan registrasi | Tidak |
| `waterfall` | Tidak | urutan registrasi | **Ya** |
| `parallel` | Ya | semua paralel | Tidak |
| `serial` | Ya | urutan registrasi | Ya |
| `bail` | Tidak | sampai ada yang bail | Ya |

### 4.1 Semantik `waterfall` — ini yang penting

> "`ctx.waterfall` is **around-middleware**. A listener receives `(...args, next)`. Call `next()` to delegate the possibly wrapped result to the next service; return without `next()` to **short-circuit**." `[READ]`

Dan aturan desainnya:

> "For **single-decision events, short-circuiting is the design**. A policy listener can return without `next()` when it owns the decision, while a listener that only annotates or observes **must delegate**."

### 4.2 Konsekuensi untuk harness

Dari `architecture.md`, event yang memakai waterfall: `[READ]`

- `agent/pre-step` — menerima, menulis ulang, atau **menolak** pesan yang di-claim
- `agent/request` — menyesuaikan kontrol sebelum request
- `llm/stream` — intersepsi streaming
- `tools/pre-execute`, `tools/execute`, `tools/post-execute` — pipeline tool

**Artinya**: kebijakan (izin, filter, transformasi) tidak perlu ditanam di kode inti. Ia **listener waterfall** yang bisa memutus rantai.

Ini pola yang sama dengan hooks di harness lain, tapi dengan **semantik eksplisit** dan **kemampuan membatalkan**.

Dan `agent/turn-stopping` adalah `serial` **tanpa `next()`** — tidak bisa dibatalkan, hanya bisa memberi nilai. `[READ]`

---

## 5. Bagaimana ini menjawab masalah harness

### 5.1 Masalah: plugin yang di-unload meninggalkan sampah

**Solusi Cordis**: revertible effect. Setiap registrasi punya disposer.

**Kenapa ini penting untuk cache**: kalau plugin MCP dibongkar, tool schema-nya hilang dari prompt. Tanpa revertible effect, schema lama mungkin tertinggal dan menghasilkan **prefix yang berbeda dari yang diharapkan** — cache break yang sulit dilacak.

### 5.2 Masalah: urutan boot rapuh

**Solusi**: reactive coeffect via `inject`.

**Kenapa penting**: DSH punya 11 seksi tool dengan urutan numerik eksplisit (1000–2800, lihat lapisan D5). Urutan itu **tidak bergantung pada urutan mount** — ia dideklarasikan. Ini yang membuat prefix deterministik.

### 5.3 Masalah: kebijakan tersebar

**Solusi**: waterfall event.

**Kenapa penting**: kebijakan izin, filter konten, dan modifikasi prompt semuanya di satu tempat (listener), bukan tersebar di banyak fungsi.

---

## 6. Anti-hipotesis

### 6.1 Apakah Cordis benar-benar dipakai, atau hanya hiasan paper?

**Verifikasi**: `package.json` DSH punya `@deepseek-ai/cordis` sebagai dependensi langsung, plus `cordis-plugin-include`, `cordis-plugin-loader`, `cordis-plugin-timer`. Dokumen `architecture.md` menyatakan: *"Every part of the product is a plugin, including the model adapter, the tool registry, the session log, and the agent loop itself."* `[READ]`

**Kesimpulan**: dipakai, bukan hiasan.

### 6.2 Apakah klaim "observational equivalence" terbukti?

**Bantahan**: saya hanya membaca abstrak, bukan 92 halaman metateori.
**Tanggapan**: **Benar.** Klaim formal tidak diverifikasi. Yang bisa dikatakan: paper mengklaimnya dan menyediakan kalkulus; pembuktiannya tidak saya periksa. Ditandai `[BELUM DIVERIFIKASI]`.

### 6.3 Apakah ini lebih baik dari pendekatan lain?

**Bantahan**: framework plugin lain juga punya lifecycle.
**Tanggapan**: perbedaannya bukan "punya lifecycle", tapi **lifecycle yang reversibel secara formal** dan **dependensi yang reaktif**. Apakah itu lebih baik dalam praktik, **tidak ada studi perbandingan**. Ini klaim arsitektural, bukan empiris.

### 6.4 Apakah ada biaya?

Ya, dan tidak dibahas di paper:

- **Kompleksitas**: 82 paket, 971 file `.md` di distribusi
- **Waktu boot**: memuat pohon plugin
- **Kesulitan debug**: efek bisa datang dari plugin mana pun
- **Developer preview**: README memperingatkan *"THERE WILL BE COMPATIBILITY-BREAKING CHANGES"* `[READ]`

---

## 7. Yang belum jelas

1. **Metateori lengkap** — 92 halaman tidak dibaca. Klaim observasional equivalence tidak diverifikasi.
2. **Biaya runtime** — tidak ada benchmark performa Cordis vs pendekatan lain.
3. **Bagaimana `dsh-hmr` bekerja** — hot module replacement untuk plugin yang punya efek reversibel. Menarik tapi belum dibaca.
4. **Debugging** — kalau ada bug, bagaimana melacak plugin mana yang menyebabkan? Belum ada dokumen yang menjelaskan.

---

## 8. Ringkasan untuk lapisan berikutnya

| Yang dibawa ke D2–D7 | Implikasi |
|---|---|
| Semua = plugin | Tidak ada "inti" untuk di-patch; semua bisa diganti dari config |
| Registrasi reversibel | Unload plugin = prefix kembali ke semula |
| Dependensi deklaratif | Urutan deterministik tanpa boot manual |
| Waterfall event | Kebijakan sebagai listener yang bisa memutus rantai |
| Context sebagai repositori | `ctx.tools`, `ctx.llm`, `ctx.sessions` sebagai titik sambung |

---

## 9. Sumber

1. Cordis paper — "A Programming Paradigm for Spatiotemporal Composability". arXiv 2608.25512, 92 halaman. https://arxiv.org/abs/2608.25512 `[READ]` (abstrak)
2. `raw/dsh/docs/cordis-primer.md` — 5 ide + 5 mode dispatch. `[READ]`
3. `raw/dsh/docs/architecture.md` — "Cordis", "Capability seams". `[READ]`
4. DSH `package.json` — dependensi Cordis. `[READ]`
5. `raw/ds-harness-readme-raw.md` — peringatan developer preview. `[READ]`
