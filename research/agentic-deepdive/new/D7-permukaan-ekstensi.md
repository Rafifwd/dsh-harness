# D7 — Permukaan Ekstensi: 20 Titik Sambung

> Lapisan 7 dari 7. Ditulis 8 November 2026.
> Sumber: `raw/dsh/docs/architecture.md` §"Where new behavior goes", `capability-seams.md`, `package.json`.

---

## 1. Prinsip

> "New behavior attaches to a **documented extension point**. Changing the loop itself updates this map." `[READ]`

Kalimat kedua itu penting: peta ini **harus** diperbarui kalau loop berubah. Artinya ini bukan dokumentasi pasif — ia dijaga.

---

## 2. Dua puluh titik sambung

`[READ]` dari tabel DSH.

### 2.1 Model & inferensi

| Tujuan | Mekanisme |
|---|---|
| Tambah provider model | daftarkan adapter di `ctx.llm` |
| Tambah kemampuan model-facing | daftarkan di `ctx.tools`; schema-nya ikut prompt assembly |

### 2.2 Eksekusi

| Tujuan | Mekanisme |
|---|---|
| Tambah shell | daftarkan backend `ctx.shell`; yang lokal spawn lewat `ctx.subprocess` |
| Tambah terminal persisten | backend `ctx.terminals` + `dsh-tool-terminal` |
| Batasi proses yang di-spawn | backend `ctx.sandbox`; konsumen membungkus argv sebelum spawn |
| Tambah akses filesystem atau kebijakan | daftarkan provider `ctx.fs` atau dengarkan event `fs/*` |
| Kelola background job | daftarkan di `ctx.jobs`; tool `job_*` membaca/menghentikan |

### 2.3 Konteks & state

| Tujuan | Mekanisme |
|---|---|
| **Intersepsi request, tool, atau turn** | event `agent/*` atau `tools/*`; `agent/turn-stopping` menghentikan turn |
| **Tambah konteks model-facing** | panggil `agent.inject()`; masuk ke request berikutnya yang di-admit |
| Tambah state sesi durable | perluas `SessionEventMap`; render dan replay dari log |
| Simpan sesi di backend baru | implementasi `SessionPersistence` (`create`/`open`/`stat`/`list`/`export`) |
| Batasi registrasi ke satu agen | pakai `agent.ctx` agen itu |

### 2.4 Orkestrasi

| Tujuan | Mekanisme |
|---|---|
| **Fork di batas turn** | `ctx.agents.create({ sessionId, seed, inheritedEventCount, meta: { isSeeded: true } })` |
| Kelola tujuan dalam sesi | `ctx.goals`; lanjutkan lewat `agent/*` |
| Beri satu sesi set kemampuan berbeda | susun agent preset; baris service butuh realm `isolate` |
| Tambah perintah manusia | daftarkan di `ctx.commands`; dispatch **tanpa** turn model |

### 2.5 Integrasi luar

| Tujuan | Mekanisme |
|---|---|
| Mulai sesi dari webhook | daftarkan aturan tepercaya di `ctx.webhookRuntime` + mount adapter provider |
| Tambah UI atau integrasi editor | kendalikan `ctx.agents`, render dari `session/event` |
| Tambah node Chat di Web Client | daftarkan `ConversationNodeDefinition` + renderer |
| Generate judul sesi | daftarkan satu-satunya provider `ctx.sessionTitle` |

---

## 3. Yang menarik dari daftar ini

### 3.1 `agent.inject()` — cara menambah konteks yang benar

> "Add model-facing context: call `agent.inject()`; it lands in the **next admitted request**." `[READ]`

**Ini bukan mengedit prompt.** Ini mengantre konteks ke request berikutnya.

Konsisten dengan D3 §7: *"injected context waits for a waking message"*. Dan dengan D5: fakta volatil masuk sebagai pesan user di akhir.

**Pola yang sama di tiga tempat**: jangan mengedit prefix, antre di suffix.

### 3.2 Fork di batas turn

```js
ctx.agents.create({
  sessionId,
  seed,
  inheritedEventCount,
  meta: { isSeeded: true }
})
```

Dan catatan pentingnya: *"**only agent-loop-published sessions persist**"*. `[READ]`

**Artinya**: sesi yang di-fork harus dipublikasikan lewat agent-loop, bukan dibuat langsung. Kalau tidak, ia tidak persisten.

`inheritedEventCount` adalah parameter yang menarik — fork mengambil **sejumlah event** dari sumber, bukan seluruhnya. Ini memungkinkan fork parsial.

### 3.3 Perintah manusia tanpa turn model

> "Add a human command: register on `ctx.commands`; it **dispatches without a model turn**." `[READ]`

**Implikasi**: slash command tidak membakar token. Ini penting untuk harness yang boros.

### 3.4 `ctx.sessionTitle` hanya satu provider

> "Generate session titles: register the **sole** `ctx.sessionTitle` provider." `[READ]`

**"Sole"** — hanya satu yang boleh terdaftar. Berbeda dari seam lain yang bisa banyak implementasi.

Kemungkinan alasan: judul sesi harus deterministik, tidak boleh berbeda tergantung plugin mana yang aktif.

---

## 4. 20 paket tool sebagai permukaan ekstensi

`[VERIFIED]` dari `package.json`:

```
tool-ask-user              tool-fs-search
tool-bash                  tool-goal
tool-bash-persistent       tool-jobs
tool-cordis                tool-present
tool-fs                    tool-pwsh
tool-pwsh-persistent       tool-ralph
tool-skill                 tool-str-replace-editor
tool-subagent              tool-subagent-control
tool-todo                  tool-web
tool-workflow              tool-workspace-dependencies
```

### 4.1 Yang mengejutkan

| Paket | Implikasi |
|---|---|
| `tool-cordis` | Model bisa **berinteraksi dengan framework plugin** — mengubah konfigurasi harness dari dalam sesi |
| `tool-ralph` | Implementasi Ralph loop (paket E §5.6) sebagai **tool**, bukan mode |
| `tool-present` | Menyajikan artefak ke user — pola "present" yang tidak umum |
| `tool-subagent-control` | Mengontrol subagen **yang sudah berjalan** — bukan hanya spawn |
| `tool-str-replace-editor` | Editor berbasis **str-replace**, bukan apply_patch |

`tool-cordis` yang paling menarik: kalau model bisa memanggil tool yang mengubah konfigurasi Cordis, maka harness **bisa memodifikasi dirinya sendiri saat berjalan**.

Ini kemungkinan terkait dengan "Creator Mode" yang diumumkan DeepSeek (paket J §3.1): *"Turn ideas into plugins that you can use."*

`[GAP]`: bagaimana `tool-cordis` bekerja dan apa batasnya.

### 4.2 Yang tidak ada

Tidak ada paket `tool-plan` atau `tool-skills` terpisah — plan mode adalah **fragmen prompt** (D5 order 500), bukan tool.

Bandingkan dengan Claude Code yang punya `EnterPlanMode`/`ExitPlanMode` sebagai **tool** — desain berbeda untuk masalah yang sama.

**Dua pendekatan:**
- **Claude Code**: plan mode = tool (model bisa memanggilnya sendiri)
- **DSH**: plan mode = fragmen prompt yang muncul/hilang

Konsekuensi cache: pendekatan DSH **memutus cache** saat plan mode aktif (D5 §1.4). Pendekatan Claude Code **tidak** — tapi menambah tool yang harus selalu ada.

---

## 5. Paket pendukung di luar tool

Dari `package.json`, selain 20 `tool-*`, ada:

| Kategori | Paket |
|---|---|
| **skill** (3) | `skill`, `skill-filesystem`, `skill-office` |
| **hooks** (2) | `hooks-claude-code`, `hooks-codex` |
| **mcp** (2) | `mcp-client`, `mcp-resources` |
| **compaction** (2) | `compaction-basic`, `compaction-tool-result-pruner` |
| **command** (2) | `command-compact`, `command-goal` |
| **goal** (2) | `goal`, `goal-round-driver` |
| **webhook** (2) | `webhook`, `webhook-github` |
| **session** (2) | `session-projection`, `session-reference` |
| **experimental** (4) | `agent-team-profile`, `schedule-bundle`, `voice-input-bundle`, `auto-review` |

### 5.1 Kompatibilitas dengan harness lain

`hooks-claude-code` dan `hooks-codex` — DSH bisa **memakai hooks dari ekosistem lain**.

Ini strategi yang cerdas: alih-alih memaksa user menulis ulang hooks, DSH mengadaptasi format yang sudah ada.

`[GAP]`: seberapa lengkap kompatibilitasnya.

---

## 6. Bandingkan dengan metode M2

| Keputusan M2 | Jawaban DSH |
|---|---|
| K1 Loop & terminasi | `agent/turn-stopping` sebagai titik henti |
| K2 Skema tool | `ctx.tools` + schema ikut prompt assembly |
| K3 Eksekusi tool | `executionMode` (D4) |
| K4 Hasil tool | `projectContent` / `finalizeContent` (D4) |
| K5 Susunan prompt | `SECTION_ORDERS` (D5) |
| K6 State | `SessionEventMap` extensible (D6) |
| K7 Verifikasi | **tidak ada titik khusus** |
| K8 Izin | `ctx.approval` + guards (D4) |
| K9 Delegasi | `ctx.subagents` + `tool-subagent-control` |

**Yang tidak punya titik ekstensi**: strategi verifikasi. DSH memperlakukan verifikasi sebagai tool biasa, bukan lapisan tersendiri.

Ini kelemahan atau kesederhanaan yang disengaja? Tidak jelas. Tapi menurut M3 §5 (review harus sesi baru), tidak adanya lapisan verifikasi berarti user harus membangunnya sendiri.

---

## 7. Anti-hipotesis

### 7.1 Apakah 20 titik ekstensi itu cukup?

**Bantalan**: tidak ada titik untuk verifikasi, untuk strategi konteks selain compaction, atau untuk strategi orkestrasi.
**Tanggapan**: **Benar.** Yang ada adalah titik untuk *kemampuan*, bukan untuk *kebijakan tingkat tinggi*. Kebijakan harus dibangun di atas event.

### 7.2 Apakah `tool-cordis` berbahaya?

**Bantalan**: model mengubah konfigurasi harness = risiko keamanan.
**Tanggapan**: **Kemungkinan besar dibatasi** oleh approval/sandbox. Tapi belum diverifikasi bagaimana. `[GAP]`

### 7.3 Apakah kompatibilitas hooks Claude Code/Codex itu lengkap?

**Bantalan**: mungkin hanya subset.
**Tanggapan**: **Tidak diverifikasi.** `[GAP]`

---

## 8. Gap

1. **`tool-cordis`** — bagaimana bekerja, apa batasnya, apakah aman.
2. **`tool-ralph`** — bagaimana Ralph loop menjadi tool.
3. **Kompatibilitas hooks** Claude Code / Codex — seberapa lengkap.
4. **`agent-team-profile`** (experimental) — apakah ini implementasi multi-agen.
5. **`tool-present`** — apa yang disajikan dan bagaimana.
6. **Tidak ada titik ekstensi untuk verifikasi** — apakah sengaja.

---

## 9. Sumber

1. `raw/dsh/docs/architecture.md` §"Where new behavior goes" — 20 titik. `[READ]`
2. `raw/dsh/docs/capability-seams.md` — seam dan implementasi. `[READ]`
3. DSH `package.json` — daftar 82 paket. `[READ]`
4. D3–D6. `[internal]`
5. M2. `[internal]`
6. Paket J §3.1 — Creator Mode. `[internal]`
