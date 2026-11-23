# D4 — Sistem Tool: Pipeline, Guard, dan Bentuk Hasil

> Lapisan 4 dari 7. Ditulis 8 November 2026.
> Sumber: `raw/dsh/docs/tool-execution-pipeline.md`, `architecture.md` §Turn flow.

---

## 1. Urutan pipeline

Dari diagram (20+ node), diringkas: `[READ]`

```
1. Assistant message berisi tool-call block
2. tool/call          ← session event, DICATAT SEBELUM EKSEKUSI
3. presentCall()      ← UI kartu pending
4. tools/pre-execute  ← waterfall: hooks, permission, sandbox
5. monotonic guards   ← deny atau abstain; identitas dilindungi
6. ctx.approval       ← prompt sekali; absen/tidak bisa dijawab = DENY
7. tools/execute      ← waterfall around-dispatch: timeout, retry, metrics
8. execute()          ← body tool yang terdaftar
9. fs/write-intent / fs/edit-intent  ← hanya tool-fs
10. tool-owned events ← todo/write, fs/observed, hook/invoked, tool/ptc-dispatch
11. projectContent    ← konten yang disiapkan eksekusi
12. tools/post-execute ← waterfall: accept, block, replace, add context
13. normalisasi       ← snapshot gagal jadi isError
14. finalizeContent   ← invarian konten-saja yang terakhir
15. tools/result      ← notifikasi sinkron, hasil FROZEN
16. additionalContexts ← FIFO, diinjeksi sebagai user/message SETELAH tool/result
17. tool/result       ← session event, satu-satunya hasil yang dilihat model
18. presentResult()   ← UI kartu selesai
```

---

## 2. Keputusan desain yang bisa dipelajari

### 2.1 `tool/call` dicatat SEBELUM eksekusi

Ini bukan detail. Kalau tool crash, log tetap punya catatan bahwa tool dipanggil.

**Konsekuensi**: `deriveMessages()` bisa mencatat "tool dipanggil tapi tidak ada hasil" — dan itulah yang dilakukan untuk step gagal: *"Failed steps **record missing tool results**."* `[READ]`

Bandingkan dengan harness yang hanya mencatat hasil: kalau tool crash, riwayat tidak tahu tool itu pernah dipanggil, dan model bisa memanggilnya lagi.

### 2.2 Deny tidak melempar — ia melanjutkan

Dari diagram: `denied --> project`. `[READ]`

**Artinya**: kalau tool ditolak, pipeline **tetap berjalan** sampai `projectContent` dan `tools/result`. Model tetap menerima hasil — yaitu pesan penolakan.

Ini berbeda dari "lempar exception dan batalkan step". Model mendapat informasi bahwa ia ditolak, dan bisa mencoba cara lain.

### 2.3 Approval yang gagal = deny

> "`ctx.approval` one-shot prompt; **absent or unanswerable: deny**" `[READ]`

Ini prinsip **fail-closed** yang saya rekomendasikan di M2 K8, ditegakkan di pipeline.

Dan ada dua lapis: `pre-execute` bisa `deny` langsung, atau `ask` → approval → kalau ditolak/cancelled/unavailable → deny.

### 2.4 Monotonic guards terpisah dari waterfall

> "monotonic guards run next... **deny or abstain; identity protected**" `[READ]`

Dan: *"owner policy that **must not be reordered** remains a registered guard."* `[READ]`

**Ini nuansa yang halus**: ada dua jenis kebijakan:
- **Waterfall** — bisa di-`next()` atau short-circuit, urutannya bisa dimanipulasi plugin
- **Guard** — monotonik, tidak bisa di-reorder, hanya bisa deny atau abstain

Kebijakan yang **tidak boleh dilewati** (mis. larangan menulis di luar workspace) menjadi **guard**, bukan waterfall.

**Ini menjawab masalah nyata**: kalau semua kebijakan adalah listener waterfall, plugin jahat bisa mendaftarkan listener yang melewati kebijakan. Guard mencegahnya.

### 2.5 Around-dispatch untuk timeout dan retry

> "Around-dispatch concerns such as timeouts **wrap** `tools/execute`." `[READ]`

Timeout bukan bagian dari tool body — ia **membungkusnya**. Jadi setiap tool otomatis punya timeout, tanpa harus mengimplementasikannya.

Pola yang sama dengan middleware.

### 2.6 Normalisasi sebelum finalisasi

> "The pipeline **losslessly snapshots** the candidate result and **normalizes a snapshot failure** before the visible definition's snapshotted `finalizeContent` callback enforces its **synchronous content-only invariant**." `[READ]`

**Tiga hal berlapis:**
1. Snapshot lossless dari hasil kandidat
2. Kalau snapshot gagal → jadikan `isError`, jangan crash
3. `finalizeContent` menjaga invarian: hasil hanya boleh berupa konten

**Kenapa penting**: tool yang mengembalikan objek non-serializable tidak boleh membuat seluruh step gagal. Ia jadi error yang informatif.

### 2.7 `additionalContexts` masuk SETELAH hasil tool

> "Active-batch **additionalContexts FIFO**; injected user/message **after recorded tool results**" `[READ]`

**Ini keputusan cache yang penting.** Konteks tambahan dari tool diinjeksi **setelah** hasil tool, bukan sebelum. Jadi urutannya:

```
tool/call → tool/result → additionalContexts (user message)
```

Kalau diinjeksi sebelum, ia akan menggeser posisi tool result dan memutus prefix.

### 2.8 PTC: sub-call tanpa `additionalContexts`

> "PTC mode sends both the reserved `run_code` transport and its ordered sub-calls through the pipeline; sub-calls carry the parent token, log `tool/ptc-dispatch`, return denials as **binding rejections**, and **omit `additionalContexts` to preserve call/result adjacency**." `[READ]`

**"Preserve call/result adjacency"** — alasan eksplisit untuk menghilangkan konteks tambahan pada sub-call. Kalau ada konteks di antara call dan result, pasangan itu tidak lagi berdekatan, dan model bisa bingung.

**PTC = programmatic tool calling.** Ini pola di mana model menulis kode yang memanggil banyak tool dalam satu langkah.

---

## 3. Katalog tool

`tool-catalog.md` 106 KB berisi daftar tool lengkap. `[READ]` (sebagian)

Dari 82 paket di `package.json`, **20 adalah `tool-*`**. `[VERIFIED]` daftar lengkap:

```
dsh-tool-ask-user              dsh-tool-fs-search
dsh-tool-bash                  dsh-tool-goal
dsh-tool-bash-persistent       dsh-tool-jobs
dsh-tool-cordis                dsh-tool-present
dsh-tool-fs                    dsh-tool-pwsh
dsh-tool-pwsh-persistent       dsh-tool-ralph
dsh-tool-skill                 dsh-tool-str-replace-editor
dsh-tool-subagent              dsh-tool-subagent-control
dsh-tool-todo                  dsh-tool-web
dsh-tool-workflow              dsh-tool-workspace-dependencies
```

> **[KOREKSI 8 Nov]** Draf pertama bagian ini memuat daftar tool yang **salah** — saya menulis nama seperti `tool-search`, `tool-web-fetch`, `tool-plan`, `tool-mcp`, `tool-history`, `tool-worktree`, `tool-working-directory` yang **tidak ada** di `package.json`. Daftar di atas adalah hasil verifikasi langsung. Pelajaran: jangan menebak nama paket dari nama fitur.

**Beberapa nama yang mengejutkan:**
- `tool-cordis` — model bisa berinteraksi dengan framework plugin itu sendiri
- `tool-ralph` — implementasi Ralph loop (paket E §5.6) sebagai tool
- `tool-present` — menyajikan artefak ke user
- `tool-str-replace-editor` — editor berbasis str-replace, bukan apply_patch
- `tool-subagent-control` — mengontrol subagen yang sudah berjalan
- `tool-pwsh` + `tool-pwsh-persistent` — PowerShell sebagai tool kelas satu

**20 tool inti.** Bandingkan dengan Claude Code yang punya ~15, dan Manus yang memperingatkan soal tool overload.

Jumlah ini **di bawah** ambang yang M2 K2 sebut bermasalah (BFCL: performa turun dengan >1 tool, GeoEngine gagal di 46).

---

## 4. Seksi prompt per tool

Dari D5 §1.2: setiap tool punya **seksi prompt sendiri** dengan order numerik:

| Order | Tool | Ukuran seksi |
|---|---|---|
| 1000 | bash | 220 ch |
| 1100 | read | 331 ch |
| 1200 | write | 426 ch |
| 1300 | edit | 337 ch |
| 1400 | glob | 276 ch |
| 1500 | grep | 399 ch |
| 1600 | jobs | 511 ch |
| 2000 | web_search | 711 ch |
| 2100 | web_fetch | 370 ch |
| 2400 | goal | 659 ch |
| 2600 | workflow | 467 ch |
| 2800 | subagent | 661 ch |

**Total 12 seksi tool, ~5.370 karakter** — bagian terbesar dari system prompt 2.276 token.

Perhatikan: tool yang **tidak ada** seksi prompt-nya (`todo`, `plan`, `skill`, `mcp`, `history`, `ask-user`, `search`, `worktree`, `workspace-dependencies`, `bash-persistent`, `fs`, `pwsh`, `working-directory`) mungkin memakai deskripsi tool schema saja, atau dimuat kondisional.

`[GAP]`: hubungan antara 20 paket tool dan 12 seksi prompt belum jelas.

---

## 5. Bandingkan dengan M2

| Keputusan M2 | DSH | Penilaian |
|---|---|---|
| **K2** Skema tool | 12 seksi prompt, order tetap, tool dimuat sebagai efek | Kuat |
| **K3** Eksekusi tool | `executionMode` + barrier + rolling pool | **Lebih baik dari rekomendasi M2** yang biner |
| **K4** Hasil tool | `projectContent` → `post-execute` → `finalizeContent`, single model-facing outcome | Kuat |
| **K8** Izin | `pre-execute` → guards → approval (fail-closed) | **Kuat** — dua lapis kebijakan |

### 5.1 Yang DSH lakukan lebih baik dari M2

**Pemisahan waterfall vs guard.** M2 K8 hanya bilang "fail-closed". DSH membedakan:
- Kebijakan yang **bisa** diubah plugin → waterfall
- Kebijakan yang **tidak boleh** diubah → guard monotonik

Ini menjawab risiko yang tidak saya antisipasi: **plugin yang mendaftarkan listener bisa melewati kebijakan**.

### 5.2 Yang DSH lakukan berbeda dari rekomendasi M2

M2 K3 merekomendasikan "paralel untuk baca, serial untuk tulis". DSH melakukan hal yang lebih umum: **`executionMode` per tool**, dengan barrier dan rolling pool, dan **reklasifikasi sebelum start**.

Artinya mode bisa berubah berdasarkan kondisi, bukan hanya jenis tool.

---

## 6. Anti-hipotesis

### 6.1 Apakah pipeline 18 langkah ini terlalu berat?

**Bantahan**: setiap tool call melewati 3 waterfall, guards, approval, normalisasi, finalisasi.
**Tanggapan**: **Mungkin.** Tidak ada angka latensi. Tapi bandingkan dengan alternatif: kalau semuanya ditanam di tool body, setiap tool harus mengimplementasikan timeout, approval, error handling sendiri — dan kemungkinan besar tidak konsisten.

### 6.2 Apakah "guard monotonik" benar-benar tidak bisa dilewati?

**Bantahan**: klaim di dokumen, belum diverifikasi kode.
**Tanggapan**: **Belum diverifikasi.** Yang bisa dikatakan: desainnya memisahkan guard dari waterfall, dan dokumen menyatakan guard tidak bisa di-reorder. Bukti kodenya tidak diperiksa. `[BELUM DIVERIFIKASI]`

### 6.3 Apakah 20 tool itu terlalu banyak?

**Bantahan**: M2 K2 mengutip BFCL bahwa performa turun dengan banyak tool.
**Tanggapan**: 20 masih di bawah ambang bermasalah. Dan penting: **tidak semua 20 punya seksi prompt** — hanya 12. Kemungkinan sisanya dimuat kondisional. Kalau benar, jumlah tool efektif lebih kecil. `[GAP]`

### 6.4 Apakah `additionalContexts` setelah tool result benar-benar menjaga cache?

**Bantalan**: menambahkan user message setelah tool result tetap menambah token ke suffix.
**Tanggapan**: **Benar bahwa ia menambah token.** Tapi ia **tidak menggeser** posisi yang sudah ada. Jadi prefix tetap utuh; hanya suffix yang tumbuh. Itu definisi append-only.

---

## 7. Gap

1. **Tidak ada angka latensi** untuk pipeline ini.
2. **Hubungan 20 paket tool ↔ 12 seksi prompt** belum jelas.
3. **Apakah guard monotonik ditegakkan kode** — belum diverifikasi.
4. **`executionMode`** — bagaimana ditentukan, dan apakah bisa berubah per pemanggilan.
5. **Threshold tool-result pruning** dalam byte/token — belum ditemukan.
6. **PTC (`run_code`)** — bagaimana model menulis kode yang memanggil sub-tool. Belum dibaca.

---

## 8. Sumber

1. `raw/dsh/docs/tool-execution-pipeline.md` — diagram 20+ node + narasi. `[READ]`
2. `raw/dsh/docs/architecture.md` §Turn flow. `[READ]`
3. `raw/dsh/docs/tool-catalog.md` — katalog tool (106 KB, dibaca sebagian). `[READ]`
4. DSH `package.json` — 20 paket `tool-*`. `[READ]`
5. D5 — seksi prompt per tool. `[internal]`
6. M2 K2, K3, K4, K8. `[internal]`
