# D3 — Agent Lifecycle: Turn, Step, dan Invarian

> Lapisan 3 dari 7. Ditulis 8 November 2026.
> Sumber utama: `raw/dsh/docs/agent-lifecycle.md` (sequence diagram + narasi) dan `architecture.md` §Turn flow.

---

## 1. Dua satuan yang didefinisikan tegas

> "A **step** is one model request plus the tools it calls. A **turn** is zero or more steps: it **opens before its first input is claimed and closes once nothing is owed**." `[READ]`

| Satuan | Definisi | Kapan berakhir |
|---|---|---|
| **step** | 1 request model + tool yang dipanggilnya | setelah `step/end` |
| **turn** | 0 atau lebih step | saat "tidak ada yang terutang" |

**"Nothing is owed"** adalah rumusan yang lebih tepat dari "model berhenti memanggil tool". Yang dihitung bukan hanya tool call, tapi juga **input yang menunggu di inbox**.

---

## 2. Urutan lengkap

Diringkas dari `agent-lifecycle.md`: `[READ]`

```
user: followup(content)
  → agent/inbox/spliced, agent/inbox/inserted
  → driver bangun
  → turn/start
     claim pending input + satu pesan antre
     → agent/inbox/claimed per pesan
     → ctx.tools.resolve()  (sekali per step yang diusulkan)
     → system-prompt/assemble  ← waterfall
     → agent/pre-step          ← waterfall: reject atau enter(messages)
     ── kalau ditolak / kosong / gagal: turn ditutup tanpa step ──
     → step/start
     → agent/request           ← waterfall
     → llm.prepareCall()
     → system/message, user/message  (admission)
     → request/header, request/context
     → derive & freeze request dari log
     → llm/stream              ← waterfall
        → StreamChunk*
        → agent/assistant-stream (transient)
     ── gagal: assistant/attempt → agent/request-error → retry atau simpan error ──
     ── sukses: assistant/message ──
     → classify tool call by executionMode
     → loop: tool/call → tools/pre-execute → execute → tools/post-execute → tool/result
     → step/end
     → dispose step tool set
     → kalau berhenti alami & inbox kosong: agent/turn-stopping (serial)
     → kalau ada input: claim lagi, ulangi pre-step
  → turn/end
  → agent/status idle
```

---

## 3. Invarian yang dijaga

### 3.1 "Model-visible means logged"

Ini invarian paling kuat di seluruh arsitektur DSH. `[READ]`

> "**Model-visible means logged.** Every model request must be **reconstructable from the log**. New model-visible inputs require session events."

**Artinya**: kalau model bisa melihat sesuatu, sesuatu itu harus ada di log. Tidak ada jalur pintas.

**Konsekuensi**:
- Tidak bisa menyuntik konteks yang tidak tercatat
- Replay selalu mungkin
- Debug tidak menebak

Dan mekanismenya: `deriveMessages()` **memproyeksikan** riwayat model dari log. Riwayat bukan struktur terpisah; ia **turunan**. `[READ]`

### 3.2 Pembatalan tidak meng-commit apa pun

> "cancellation during either async phase **commits neither system nor users**" `[READ]`

Ada **dua fase async** sebelum commit: `prepareCall()` dan admission. Kalau dibatalkan di antaranya, tidak ada yang masuk log.

Ini mencegah state setengah jadi.

### 3.3 Retry tidak mengulang assembly

> "Retries **do not repeat assembly or `agent/pre-step`**." `[READ]`

Dan dari lifecycle: *"retry in the open step: prepare and reconcile the same rendered assembly without repeating pre-step or users."* `[READ]`

**Kenapa ini penting untuk cache**: kalau retry mengulang assembly, prompt bisa berbeda dari percobaan pertama → cache miss. DSH memakai **assembly yang sama**.

### 3.4 Freeze request dari log

> "derive and freeze request from the log" `[READ]`

Request **dibekukan** sebelum dikirim. Ada konsep "freeze evidence" untuk identitas yang dibekukan: *"The loop sends immutable requests with live cancellation and reuses freeze evidence for frozen identities."* `[READ]`

**Artinya**: request yang dikirim tidak bisa berubah di tengah jalan, dan kalau request yang sama dikirim lagi, ia dikenali.

---

## 4. Dua lapisan event

Ini pemisahan yang penting dan mudah terlewat. `[READ]`

| Lapisan | Contoh | Sifat |
|---|---|---|
| **Session events** (durable) | `turn/*`, `step/*`, `system/message`, `user/message`, `assistant/message`, `assistant/attempt`, `tool/*` | tercatat, bisa direplay |
| **Live events** (transient) | `agent/assistant-stream` chunk, `agent/inbox/*`, `agent/status` | proses-lokal, hilang kalau proses mati |

Dan aturannya:

> "`agent/assistant-stream` publishes process-local start, transient chunk, and end frames... a **hard process loss before settlement leaves no durable attempt stream**." `[READ]`

**Artinya**: kalau proses mati di tengah streaming, tidak ada catatan attempt itu. Ia **tidak** masuk riwayat model.

Ini keputusan desain yang menghindari riwayat setengah jadi — tapi juga berarti kehilangan jejak.

---

## 5. Waterfall sebagai titik kebijakan

Empat waterfall yang mengontrol perilaku: `[READ]`

| Event | Fungsi | Bisa membatalkan? |
|---|---|---|
| `agent/pre-step` | menerima / menulis ulang / **menolak** pesan | **ya, otoritatif** |
| `agent/request` | menyesuaikan kontrol sebelum request | tidak mengubah provider/model/effort |
| `llm/stream` | intersepsi streaming | ya, short-circuit |
| `tools/pre-execute` | menyetujui/menolak tool call | ya |
| `agent/request-error` | memutuskan retry | ya |

Dan `agent/turn-stopping` adalah **serial tanpa `next()`** — tidak bisa dibatalkan, hanya memberi nilai. `[READ]`

### 5.1 `agent/pre-step` adalah yang paling berkuasa

> "The returned `agent/pre-step` decision is **authoritative**; listeners wrapping `next()` preserve downstream messages and `startsRequestSeries` unless replacement is intentional." `[READ]`

**Ini titik di mana compaction masuk.** Dari lifecycle:

> "`dsh-compaction-basic` uses **`agent/pre-step`** for pressure before request derivation and `agent/request-error` only for canonical context overflow. Once either trigger qualifies, optional **tool-result pruning runs before summary selection**." `[READ]`

### 5.2 Urutan compaction yang eksplisit

```
tekanan terdeteksi (pre-step atau context overflow)
  → tool-result pruning (opsional, duluan)
  → summary selection (kemudian)
  → recovery di dalam step yang sama
  → retry HANYA kalau pruning/summarization memajukan surface replacement generation
  → kalau tidak: error asli tetap otoritatif
```

**Poin kuncinya**: *"retries only when pruning or summarization **advances the surface replacement generation**; otherwise the original request error remains authoritative."* `[READ]`

Ini mencegah loop retry yang tidak berguna: kalau compaction tidak mengubah apa pun, jangan retry.

---

## 6. Execution mode tool

> "Driver->>Tools: **classify pending call by executionMode**" dan *"loop barriers and bounded rolling pool, reclassify before start"* `[READ]`

**Artinya**: tool punya `executionMode` yang menentukan apakah ia boleh berjalan paralel. Ada **barrier** dan **rolling pool** dengan batas.

Dan ada **reklasifikasi sebelum start** — mode bisa berubah antara perencanaan dan eksekusi.

Ini menjawab M2 K3 (paralel vs serial): DSH tidak memilih salah satu, tapi **mengklasifikasikan per tool**.

---

## 7. Steering dan injeksi konteks

> "Steering and injected context pass through the same waterfall after a later claim operation takes their next-step batch." `[READ]`

**Artinya**: pesan yang kamu kirim saat agen berjalan ("steering") masuk lewat jalur yang sama dengan pesan normal. Tidak ada jalur khusus.

Dan: *"One inbox feeds the driver; injected context waits for a waking message."* `[READ]`

Konteks yang diinjeksi **menunggu** pesan yang membangunkan driver. Ia tidak menyela di tengah step.

**Implikasi cache**: injeksi tidak mengedit prefix, ia mengantre di suffix. Sesuai prinsip D5.

---

## 8. Bandingkan dengan metode M2

| Keputusan M2 | Jawaban DSH | Kualitas |
|---|---|---|
| **K1** Loop & terminasi | turn "closes once nothing is owed" + budget lewat `agent/turn-stopping` | **Kuat** — definisi formal |
| K2 Skema tool | `ctx.tools.resolve()` sekali per step | Kuat |
| **K3** Eksekusi tool | `executionMode` + barrier + rolling pool | **Kuat** — lebih baik dari rekomendasi M2 yang biner |
| **K4** Hasil tool | tool-result pruner (D5) | Kuat |
| K5 Susunan prompt | `SECTION_ORDERS` (D5) | Kuat |
| **K6** State | log sebagai sumber, `deriveMessages()` | **Sangat kuat** — invarian formal |
| K7 Verifikasi | **tidak ada seam khusus** | Netral |
| K8 Izin | `agent/pre-step` + `ctx.approval` | Kuat |
| K9 Delegasi | `ctx.subagents` + `agent/inbox` | Kuat |

---

## 9. Anti-hipotesis

### 9.1 Apakah "model-visible means logged" benar-benar ditegakkan?

**Bantahan**: klaim di dokumen belum tentu dijaga kode.
**Tanggapan**: dokumen menyebut mekanisme penegakannya: *"Plugins changing existing message content register **pure message projections**"* dan *"New model-visible inputs require session events."* `[READ]` Tapi saya **tidak memeriksa kode** untuk memastikan ada assertion yang gagal kalau dilanggar. `[BELUM DIVERIFIKASI]`

### 9.2 Apakah arsitektur event ini menambah latensi?

**Bantahan**: 30+ event per turn, banyak waterfall.
**Tanggapan**: **Tidak diukur.** Tidak ada benchmark latensi DSH di dokumen yang saya baca. Waterfall yang di-await (`parallel`, `serial`) bisa menambah latensi kalau listener lambat.

### 9.3 Apakah 5 waterfall itu cukup, atau terlalu banyak titik kebijakan?

**Bantahan**: makin banyak titik, makin sulit dilacak.
**Tanggapan**: trade-off nyata. Tapi setiap waterfall punya peran berbeda dan semantiknya dideklarasikan (`@mode`). Yang tidak jelas: bagaimana melacak **urutan** listener saat ada banyak plugin yang mendaftar.

### 9.4 Apakah `assistant/attempt` yang hilang saat crash adalah masalah?

**Bantahan**: kehilangan jejak attempt yang gagal.
**Tanggapan**: **Ya, tapi disengaja.** Alternatifnya adalah mencatat attempt setengah jadi, yang lebih buruk untuk replay. Trade-off yang wajar, tapi berarti diagnosa kegagalan crash bergantung pada log di luar session.

---

## 10. Gap

1. **Tidak ada angka latensi** untuk arsitektur event ini.
2. **Tidak diverifikasi ke kode** apakah invarian "model-visible means logged" ditegakkan.
3. **Threshold compaction** — kapan `agent/pre-step` memicu pressure? Belum ditemukan angkanya.
4. **Bagaimana `executionMode` ditentukan** — per tool? per pemanggilan? Belum jelas.
5. **`agent/turn-stopping`** — bagaimana budget langkah/biaya ditegakkan. Belum dibaca.

---

## 11. Sumber

1. `raw/dsh/docs/agent-lifecycle.md` — sequence diagram lengkap + narasi compaction. `[READ]`
2. `raw/dsh/docs/architecture.md` §Turn flow, §Session log. `[READ]`
3. D1 — efek reversibel. `[internal]`
4. D2 — seam. `[internal]`
5. D5 — konteks & compaction. `[internal]`
6. M2 — 9 keputusan. `[internal]`
