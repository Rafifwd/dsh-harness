# D2 — Arsitektur DeepSeek Harness: Mikro-kernel & Capability Seams

> Lapisan 2 dari 7. Ditulis 8 November 2026.
> Tujuan: memahami bagaimana DSH memisahkan inti dari yang bisa diganti, dan **mengapa pemisahan itu penting untuk harness**.

---

## 1. Angka dasar

`[COMPUTED]` dari `raw/dsh/docs/capability-seams.md`:

| Peran | Jumlah |
|---|---|
| `core` — tulang punggung | **62** |
| `seam` — bisa diganti | **36** |
| `service` — layanan biasa | 10 |
| `bundle` — titik komposisi | 1 |
| **Total service** | **109** |

**36 seam yang bisa diganti** adalah inti arsitekturnya.

---

## 2. Apa itu "seam"

Definisi DSH: `[READ]`

> "A **seam** is a swappable capability with three roles: a **Service Definition** declaring the interface, a **Service Provider** implementing it, and a **Consumer** using it, commonly a model-facing tool. A package may combine roles, but one role alone is not a seam; **adding a capability means designing all three**."

### 2.1 Kenapa tiga peran, bukan satu

Kalau kamu hanya punya interface tanpa provider, itu bukan seam — itu deklarasi kosong. Kalau hanya provider tanpa consumer, tidak ada yang memakainya.

Aturan "desain ketiganya" mencegah abstraksi yang tidak pernah dipakai.

### 2.2 Contoh yang paling menjelaskan

> "Filesystem and subprocess providers share one execution world, so pointing them at a remote sandbox moves Bash, PTY, and LSP with them, **with no provider forks**." `[READ]`

**Artinya**: mengganti `ctx.fs` dan `ctx.subprocess` ke sandbox remote **otomatis** memindahkan Bash, terminal, dan language server. Tidak perlu fork kode.

Ini yang membuat DSH bisa berjalan di tiga mode (lokal, sandbox, cloud) dengan kode yang sama.

---

## 3. 36 seam, dikelompokkan

`[READ]` dari tabel capability-seams.

### 3.1 Eksekusi & isolasi (9)
`ctx.fs`, `ctx.subprocess`, `ctx.shell`, `ctx.terminals`, `ctx.sandbox`, `ctx.approval`, `ctx.jobs`, `ctx.worktrees`, `ctx.workingDirectory`

**Yang bisa diganti**: apakah tool berjalan di disk lokal, sandbox, atau remote. Dan bagaimana izin ditegakkan.

### 3.2 Model & inferensi (4)
`ctx.llm`, `ctx.deepseekLlmApiExtensions`, `ctx.ptcRuntime`, `ctx.speechToText`

`ctx.llm` adalah seam paling penting: adapter provider terdaftar di sini, dan *"the loop and compaction call the provider-neutral stream service."* `[READ]`

### 3.3 Persistensi & state (8)
`ctx.sessionPersistence`, `ctx.storage`, `ctx.sessionQuery`, `ctx.spillStore`, `ctx.compaction`, `ctx.skills`, `ctx.fileReferences`, `ctx.sessionTitle`

`ctx.sessionPersistence` punya implementasi `session-persistence-jsonl` — satu artefak per sesi. `[READ]`

### 3.4 Kredensial & otorisasi (4)
`ctx.credentials`, `ctx.deepseekAccount`, `ctx.authorization`, `ctx.sessionTelemetry`

Aturan kredensial yang eksplisit:

> "Configuration carries **references** to secrets; providers own the values. Consumers resolve **per operation**, so a rotated credential reaches the very next request; the settings controller exposes **value-free views** and write-only storage." `[READ]`

**Ini prinsip yang bisa disalin**: konfigurasi menyimpan referensi, bukan nilai. Nilai hanya dibaca provider, per operasi.

### 3.5 Ekstensi & interaksi (7)
`ctx.mcpResources`, `ctx.browserUse`, `ctx.computerUse`, `ctx.subagents`, `ctx.workflowEngine`, `ctx.userQuestions`, `ctx.lsp`

### 3.6 Lain-lain (4)
`ctx.attachments`, `ctx.forge`, `ctx.web`, `ctx.directoryPicker`

---

## 4. Komposisi: profile dan bundle

Ini bagian yang menjelaskan **bagaimana 109 service dirakit**. `[READ]`

> "A running `dsh` is a **plugin tree composed at boot from ordered layers**."

### 4.1 Empat jenis lapisan

> "Layers apply to an empty entry list: **the profile's ordered bundles, its `cordis.patch.yml`, the home patch, then `--patch` overlays**." `[READ]`

Urutan itu penting: patch belakangan **menimpa** yang awal.

### 4.2 Profile yang dikirim

`web`, `headless`, `sdk`, `sdk-minimal`, `acp`. `[READ]`

> "`dsh-base` is the shared first layer of the `web`, `headless`, `sdk`, and `acp` profiles: model adapters, tools, persistence, sandbox and approval policy, settings, credentials, telemetry."

Dan pengecualian yang menarik:

> "`dsh-sdk-minimal` is the deliberate exception: one bundle owns its complete explicit SDK tree and **does not apply `dsh-base`**." `[READ]`

**Artinya**: ada jalur "minimal" yang sengaja tidak memakai base, untuk keperluan SDK yang deterministik.

### 4.3 Bagaimana patch bekerja

> "A patch targets a row by id and **replaces its whole config**, or inserts new rows. A `preset` patch applies these operations inside that declaration's `config.plugins`, with the same layer precedence." `[READ]`

Dan bisa dilihat langsung:

```sh
dsh --profile web --dump-config
```

> "**Any row it prints can be replaced by a patch of your own.**" `[READ]`

Ini pernyataan yang kuat: tidak ada konfigurasi tersembunyi.

---

## 5. Yang membuat arsitektur ini berbeda

### 5.1 Tidak ada inti untuk di-patch

> "There is **no privileged core to patch**: you extend dsh by **mounting a plugin beside the others**, and registrations are effects that unwind when their plugin unloads." `[READ]`

Bandingkan dengan harness lain: biasanya ada kode inti yang harus di-fork untuk mengubah perilaku. Di DSH, kamu menambah plugin.

**Konsekuensi**: agent loop itu sendiri adalah plugin. `[READ]`

> "Every part of the product is a plugin, **including the model adapter, the tool registry, the session log, and the agent loop itself**."

### 5.2 HMR (hot module replacement)

> "YAML controls HMR: base enables config-only `dsh-hmr`; headless, SDK and ACP disable it; `sdk-minimal` omits it." `[READ]`

Dari `ctx.hmr`: *"Owns module and exact configuration watchers; application mutations share its queue and automatic reloads await the application file lock."* `[READ]`

**Ini fitur yang tidak umum.** Bisa mengubah plugin saat berjalan. Karena registrasi reversibel (D1), reload tidak meninggalkan sampah.

---

## 6. Implikasi untuk metode harness (M2)

Arsitektur DSH menjawab beberapa keputusan di M2 dengan cara yang lebih formal dari yang saya dokumentasikan:

| Keputusan M2 | Jawaban DSH |
|---|---|
| **K2 Skema tool** | Tool schemas didaftarkan sebagai efek reversibel; unload → schema hilang |
| **K5 Susunan prompt** | Prompt sections punya `SECTION_ORDERS` numerik (D5) |
| **K6 State** | `ctx.sessions` sebagai tulang punggung append-only |
| **K7 Verifikasi** | Tidak ada seam khusus verifikasi — verifikasi adalah tool biasa |
| **K8 Izin** | `ctx.approval` + `ctx.sandbox` sebagai seam terpisah |
| **K9 Delegasi** | `ctx.subagents` sebagai seam |

**Yang tidak dijawab DSH**: tidak ada seam untuk "strategi kompresi" selain `ctx.compaction`. Dan tidak ada seam untuk "strategi review".

---

## 7. Anti-hipotesis

### 7.1 Apakah 36 seam itu terlalu banyak?

**Bantahan**: setiap seam menambah kompleksitas. 109 service untuk sebuah harness terdengar over-engineered.
**Tanggapan**: mungkin. Tapi bandingkan dengan alternatifnya: kode monolitik yang harus di-fork untuk setiap perubahan. Pertanyaan sebenarnya: **berapa banyak seam yang benar-benar dipakai berbeda?** Dari tabel, sebagian besar seam hanya punya **satu implementasi** (mis. `ctx.skills`, `ctx.sessionTitle`). Seam dengan banyak implementasi: `ctx.llm` (2), `ctx.browserUse` (3), `ctx.computerUse` (2). **Jadi sebagian besar seam adalah kesiapan, bukan kebutuhan aktual.**

### 7.2 Apakah klaim "tidak ada inti" benar?

**Bantahan**: `dsh-base` adalah layer wajib untuk 4 dari 5 profile.
**Tanggapan**: **Benar bahwa `dsh-base` adalah konsentrasi.** Tapi ia adalah **bundle** (komposisi), bukan kode inti — bisa di-patch per baris. Dan `sdk-minimal` membuktikan base bukan wajib mutlak.

### 7.3 Apakah arsitektur ini menyelesaikan cache-stability?

**Bantahan**: arsitektur pengelolaan service tidak otomatis membuat prompt stabil.
**Tanggapan**: **Benar.** Cache-stability datang dari dua hal lain: urutan `SECTION_ORDERS` (D5) dan pemisahan runtime context ke pesan user. Arsitektur plugin hanya **memungkinkan** itu, tidak menjaminnya.

---

## 8. Yang belum jelas

1. **Berapa biaya boot** dari 109 service. Tidak ada angka.
2. **Bagaimana debugging** ketika 109 service berinteraksi. Tidak ada dokumen.
3. **Apakah `--dump-config` benar-benar lengkap.** Klaimnya ya, belum diverifikasi dengan menjalankan.
4. **Bagaimana `dsh-hmr` menangani efek yang tidak reversibel** (mis. proses yang sedang berjalan).

---

## 9. Sumber

1. `raw/dsh/docs/architecture.md` — Cordis, profiles, bundles, capability seams. `[READ]`
2. `raw/dsh/docs/capability-seams.md` — tabel 109 service dengan peran. `[READ]`
3. `raw/dsh/docs/cordis-primer.md` — efek reversibel. `[READ]`
4. D1 — fondasi formal. `[internal]`
