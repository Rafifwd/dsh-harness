# D13 — Tiga Loop yang Sudah Ada di DSH

> Ditemukan 8 November 2026 saat menyiapkan riset loop engineering.
> **Kesimpulan awal: DSH tidak perlu diberi loop. DSH sudah punya tiga.**

---

## 1. Temuan utama

Saya hendak merencanakan "menerapkan loop engineering ke DSH". Sebelum itu saya cek dulu apakah DSH sudah punya.

**Sudah. Tiga lapis.** `[READ]` — kode terpasang v0.2.0-rc.2

| Loop | Paket | Kegunaan | Order prompt |
|---|---|---|---|
| **Agent loop** | `dsh-agent-loop` | Siklus dasar: satu turn = banyak step | — |
| **Goal round** | `dsh-goal` + `goal-round-driver` + `tool-goal` | Objektif dalam sesi yang **sama** | `TOOL_GOAL: 2400` |
| **Ralph loop** | `dsh-tool-ralph` | Objektif dengan child **segar** tiap ronde | `TOOL_RALPH: 2700` |

Ditambah satu pendukung:
| **Checkpoint policy** | `dsh-session-checkpoint-policy` | Titik durabilitas sebelum request & tool dispatch |

Ini mengubah rencana. Bukan "bangun loop", tapi **"pilih loop mana untuk tugas apa, lalu setel parameternya"**.

---

## 2. Loop 1 — Agent loop (dasar)

`[READ]` `raw/dsh/docs/architecture.md:63`

- Service: `ctx.agentLoop`
- Paket: `dsh-agent-loop`
- Sifat: **satu-satunya loop konkret**. Paket ekstensi bergantung pada event `dsh-agent`, bukan pada paket ini.

Konfigurasi `[READ]` `config-catalog.md:107`:
```ts
interface Config {
  maxParallelToolCalls: Volatile<number>   // 1 = serial
  agents: (AgentOptions & { id, sessionId?, cwd?, resumeSessionId? })[]
}
```

**Yang penting:** loop ini bisa **diganti dari konfigurasi**. Kutipan arsitektur: *"every part of the product is a plugin, including the model adapter, the tool registry, the session log, and the agent loop itself, so each is replaceable from configuration."*

**Implikasi:** kalau mau loop yang berbeda secara fundamental, jangan tambal — ganti plugin. Tapi `ctx.agentLoop` adalah `bundle` (satu implementasi konkret, bukan seam), jadi menggantinya berarti kehilangan seluruh perilaku default.

---

## 3. Loop 2 — Goal round (sesi sama)

### 3.1 Anatomi

`[READ]` `raw/dsh/docs/glossary.md:25-27`

| Istilah | Definisi |
|---|---|
| **goal** | Satu objektif durabel pada sesi yang ada. Fase: `active` / `paused` / `blocked` / `complete`, dengan revisi & cap ronde |
| **goal round** | Satu siklus kontinuasi. Dimaterialkan sebagai **satu turn bersumber-goal**, bisa berisi nol atau lebih step |
| **goal activation** | Izin process-local: `armed` / `disarmed`. **Sengaja tidak ada di replay durabel** |

Kalimat kunci glossary: *"A goal is state, not a scheduler or a separate conversation; the session log remains its source of truth."*

### 3.2 Tiga paket, tiga tugas

`[READ]` dari config-catalog:

| Paket | Config | Peran |
|---|---|---|
| `dsh-goal` | `defaultMaxGoalRounds` | Domain state, proyeksi sesi |
| `dsh-goal-round-driver` | — | Penggerak: menyuntik prompt ronde, admit turn |
| `dsh-tool-goal` | `blockedAfterConsecutiveRounds` (default **3**) | Tool `create_goal` / `update_goal` |
| `dsh-command-goal` | — | Slash command `/goal` untuk manusia |

### 3.3 Prompt ronde — ditulis ulang tiap ronde

`[READ]` `dsh-goal-round-driver/lib/index.js:11-15`

```
<goal_round>
Objective: "<objektif>"
Round: N/M

Continue working toward the objective in this same session.
Treat the current workspace, tool results, and durable session state as
authoritative; inspect them instead of assuming earlier narration is still current.
Make concrete progress and verify the result.
Before claiming completion, gather evidence that the whole objective is achieved,
read the current goal, and mark it complete.
If work remains, leave the goal active for the next round.
Follow the configured goal-tool policy before reporting a blocker.
</goal_round>
```

**Tiga hal yang layak dicatat:**

1. *"inspect them instead of assuming earlier narration is still current"* — DSH **secara eksplisit** menyuruh model tidak percaya narasi sendiri. Ini mitigasi context rot di level prompt.
2. *"gather evidence that the whole objective is achieved"* — verifikasi diminta, tapi **tidak ditegakkan**.
3. Prompt dikirim sebagai pesan user, bukan system → **tidak merusak prefix cache** `[COMPUTED]` dari D5 §2.1.

### 3.4 Disarm — keputusan desain paling tajam

`[READ]` glossary:26 + `goal-round-driver` baris 87-346 (banyak titik `disarm`)

**Activation sengaja hilang saat replay.** Artinya:

| Kejadian | Efek |
|---|---|
| Proses restart | Goal `armed` → jadi `disarmed` |
| Resume sesi | Butuh manusia ketik `/goal` lagi |
| Fork sesi | Sama — butuh rearm |
| Model mau lanjut sendiri | **Tidak bisa** |

**Mengapa ini bagus:** loop otonom yang bertahan melewati restart adalah loop yang bisa membakar uang tanpa ada yang melihat. DSH memilih **fail-closed**: kalau tidak ada manusia, berhenti.

**Anti-tesis:** ini juga berarti loop panjang **tidak bisa unattended melewati restart**. Untuk beban kerja CI/semalam, ini justru hambatan. DSH mengakuinya lewat pemisahan tegas: *"A goal is state, not a scheduler."* Kalau butuh scheduler, itu di luar cakupan goal.

### 3.5 `blockedAfterConsecutiveRounds: 3`

`[READ]` `dsh-tool-goal/lib/index.js:115`

```js
const Config = z.object({ blockedAfterConsecutiveRounds: z.number().step(1).min(1).default(3) });
```

Dan teks panduan yang di-inject ke prompt `[READ]` baris 196:

> *"Mark blocked only after the same blocking condition persists for at least 3 consecutive goal rounds, and report that concrete condition in blocked_reason; **difficulty, uncertainty, or useful remaining work is not blocked**."*

**Ini kontrol kualitas yang jarang.** Kebanyakan harness membiarkan model bilang "saya stuck" kapan saja. DSH memaksa kondisi yang sama bertahan tiga ronde.

**Anti-tesis:** tiga ronde bisa jadi mahal. Kalau ronde 1 sudah jelas blocked, model tetap dipaksa mengulang dua kali. Biaya nyata: 2 turn terbuang.

---

## 4. Loop 3 — Ralph (child segar tiap ronde)

### 4.1 Bukan sekadar "goal dengan nama lain"

`[READ]` glossary:44

> *"Ralph loop — one foreground fresh-agent workflow run toward an immutable objective. It is a model-facing tool policy composed from workflow and subagent primitives, **not a same-session goal, agent-loop mode, scheduler, or generic workflow-script feature**."*

Perbedaan inti:

| | Goal round | Ralph round |
|---|---|---|
| Sesi anak | **Sama** dengan induk | **Baru**, tanpa seed |
| Riwayat percakapan | Diwarisi | **Kosong** |
| Memori antar ronde | Log sesi | **Workspace bersama** + handoff ≤16 KB |
| Konteks tumbuh? | Ya | **Tidak** — tiap ronde mulai dari nol |
| Cache induk | Dipakai ulang | Tidak tersentuh |

**Ini jawaban langsung untuk masalah context window.** Ralph adalah loop yang **konteksnya tidak pernah tumbuh**.

### 4.2 Skema status — sempit dan eksplisit

`[READ]` `dsh-tool-ralph/lib/index.js:85-123`

```
setiap ronde → report { status, summary, evidence, nextSteps, blocker }
  status = continue  → ronde berikutnya
  status = complete  → berhenti, sukses
  status = blocked   → berhenti, butuh manusia
```

Hasil akhir:
| Status | Arti |
|---|---|
| `complete` | Worker melaporkan selesai |
| `blocked` | Worker melaporkan terhalang |
| `budget-limited` | Habis `maxRounds` (default **256**) |
| `round-failed` | `agent()` mengembalikan `null` |

### 4.3 Default & batas

`[READ]` baris 20-21, 128-133

| Parameter | Default | Batas |
|---|---|---|
| `maxRounds` | 256 | ceiling deployment |
| `maxHandoffChars` | 16.384 | per ronde |
| `maxResultChars` | 16.384 | teks terminal |

Handoff **divalidasi ukurannya**, dan kalau lewat → `throw`, bukan dipotong diam-diam `[READ]` baris 91-93. Ini konsisten dengan S3 (gagal terlihat).

### 4.4 DSH mengakui sendiri masalah maker/checker

`[READ]` `dsh-tool-ralph/lib/index.js:296-298` — teks prompt section:

> *"**Completion and blockers are worker reports, not independent evaluation.**"*

Ini kalimat luar biasa jujur. DSH tahu bahwa Ralph yang dinilai oleh worker itu sendiri **bukan verifikasi**. Dan ia mengatakannya ke model, bukan menyembunyikannya.

**Konsekuensi:** kalau butuh gate kualitas nyata, Ralph saja tidak cukup. Harus ada pemeriksa di luar — dan DSH tidak menyediakannya (lihat D7 §6: tidak ada seam verifikasi).

### 4.5 Pagar pemakaian

`[READ]` baris 297:

> *"Use the ralph tool ONLY when the direct human explicitly asks for a Ralph loop or fresh-agent iterative execution."*

Dan di prompt worker `[READ]` baris 102:
> *"Do not call the ralph tool: this round already is its worker."*

**Dua pagar:** model tidak boleh memulai Ralph sendiri tanpa manusia minta, dan worker tidak boleh rekursi.

---

## 4b. Loop 4 (implisit) — Workflow engine sebagai graf-sebagai-kode

`[READ]` `raw/dsh/docs/tool-catalog.md` — tool `workflow`

DSH tidak punya DAG deklaratif. Tapi `ctx.workflowEngine` punya tiga primitif yang **persis** topologi graf:

| Hook | Topologi |
|---|---|
| `agent(prompt, opts)` | Satu node |
| `pipeline(items, ...stages)` | Fan-out **tanpa** barrier — tiap item lewat semua stage sendiri-sendiri |
| `parallel(thunks)` | Fan-out **dengan** barrier — tunggu semua, baru lanjut |

Perhatikan dokumentasinya `[READ]`:

> *"`pipeline` — run each item through the stages independently with **NO barrier** between stages ... `parallel` — run zero-argument functions concurrently and await ALL of them (**a barrier**; use only when a stage genuinely needs every prior result together)"*

**Itu bahasa graf.** `pipeline` = pipelined dataflow. `parallel` = fork-join. Dan DSH memberi anjuran eksplisit: *"prefer this [pipeline] for multi-stage work"*.

### Mengapa ini keputusan desain yang menarik

| | LangGraph (deklaratif) | DSH (kode) |
|---|---|---|
| Bentuk | `StateGraph`, `add_node`, `add_edge` | Fungsi JS biasa |
| State | Channel eksplisit, immutable | Closure variabel |
| Checkpoint | Built-in, per-node | `session-checkpoint-policy` (per-request/tool) |
| Inspeksi | Graf bisa digambar | Harus dibaca sebagai kode |
| Batas | Skema state dibatasi framework | Tidak ada batas — bisa apa saja |

**Keuntungan DSH:** tidak ada framework yang harus dipelajari, tidak ada state schema, tidak ada abstraksi bocor. `phase()` dan `log()` memberi visibilitas tanpa mesin state.

**Kerugian DSH:** tidak bisa **menggambar** alurnya, tidak bisa **memvalidasi** topologi sebelum jalan, tidak ada checkpoint per-node. Kalau skrip salah, seluruh workflow gagal (`[READ]`: *"Misused hooks ... end the whole script"*).

**Implikasi untuk graph engineering:** DSH sudah "graph-capable" tanpa menyebut kata graf. Yang tidak ada adalah **garansi struktural** — validasi topologi, checkpoint per node, dan visibilitas graf.

`[GAP]` Tidak ditemukan: apakah workflow engine bisa di-resume dari tengah setelah crash. `session-checkpoint-policy` bekerja di level request/tool, bukan di level node workflow.

---

## 5. Checkpoint policy — penguat durabilitas

`[READ]` `dsh-session-checkpoint-policy/lib/index.js:19-52`

> *"request prefix is durable. A checkpoint rejection prevents adapter dispatch."*

Titik checkpoint:
1. Model call — sebelum adapter dispatch
2. Top-level tool call — sebelum badan tool
3. Batas request berikutnya

**Arti:** kalau proses mati di tengah, yang sudah tercatat tidak hilang, dan yang belum tercatat tidak pernah terjadi. Ini yang membuat loop bisa di-resume.

---

## 6. Peta keputusan: loop mana untuk tugas apa

`[COMPUTED]` dari sifat di atas.

| Tugas | Loop | Alasan |
|---|---|---|
| Perbaiki bug sampai tes hijau | **Ralph** | Konteks tidak tumbuh, verifikasi = tes |
| Bangun fitur multi-hari | **Goal** | Butuh riwayat percakapan |
| Refactor besar yang bisa diverifikasi | **Ralph** | Tiap ronde segar, workspace = memori |
| Investigasi yang butuh akumulasi temuan | **Goal** | Temuan harus terakumulasi di log |
| Tugas repetitif CI | **Ralph** + scheduler luar | DSH tidak punya scheduler |
| Eksplorasi yang belum jelas tujuannya | **Sesi interaktif** | Loop butuh objektif immutable |

**Aturan yang muncul:**

> **Objektif immutable + verifikasi otomatis → Ralph.**
> **Butuh akumulasi konteks → Goal.**
> **Belum jelas mau apa → jangan loop.**

---

## 7. Anti-hipotesis

### 7.1 "Tiga loop itu terlalu banyak — bukankah goal bisa menggantikan Ralph?"

**Tidak.** Alasan teknis: goal round adalah turn di sesi yang sama → konteks tumbuh monoton. Ralph membuat child baru → konteks kembali nol.

`[COMPUTED]` Kalau tugas butuh 50 ronde dan tiap ronde menambah 3.000 token, goal akan mencapai 150.000 token di ronde 50 (sebelum compaction), sementara Ralph tetap ~3.000 + handoff 16 KB per ronde.

**Tapi anti-tesis balik:** Ralph kehilangan semua yang tidak masuk handoff. Kalau 90% nilai ada di penalaran ronde 1, Ralph membuangnya. Goal mempertahankannya.

### 7.2 "Ralph tanpa evaluator independen = sia-sia"

**Setengah benar.** `[READ]` DSH sendiri bilang *"not independent evaluation"*.

**Tapi:** untuk tugas dengan **oracle deterministik** (tes, compile, schema), worker tidak perlu jadi evaluator — tesnya yang jadi evaluator. Worker cuma perlu **menjalankan** tes dan melaporkan. Di situ penilaian diri tidak relevan.

**Kapan jadi masalah:** tugas tanpa oracle (desain, tulisan, arsitektur). Di situ "complete" dari worker adalah opini.

### 7.3 "Disarm membuat loop tidak berguna untuk automation"

**Benar untuk automation murni, salah untuk keselamatan.**

DSH memilih sisi manusia. Kalau butuh unattended, solusinya bukan melawan disarm, tapi menjalankan DSH dari luar (cron/CI memanggil `dsh` per tugas) dan membiarkan tiap invokasi punya batasnya sendiri.

### 7.4 "256 ronde default itu terlalu besar"

`[READ]` default `maxRounds: 256`.

`[COMPUTED]` Kalau satu ronde ~30 detik, 256 ronde ≈ 2 jam 8 menit. Kalau satu ronde ~2 menit, ≈ 8,5 jam.

**Tapi ini ceiling, bukan target.** Loop berhenti di ronde 1 kalau worker bilang `complete`. Default besar masuk akal karena membatasi **kerusakan**, bukan menentukan **durasi**.

**Anti-tesis:** tanpa batas biaya dalam dolar, 256 ronde bisa sangat mahal. DSH membatasi **jumlah**, bukan **uang**.

---

## 8. Gap yang tersisa

| Gap | Status |
|---|---|
| Tidak ada evaluator independen untuk Ralph | `[READ]` diakui di prompt |
| Tidak ada scheduler / cron | `[READ]` "not a scheduler" |
| Batas biaya dalam dolar | `[GAP]` tidak ditemukan |
| Angka latensi per ronde | `[GAP]` tidak diukur |
| Apakah Ralph benar-benar lebih murah dari goal | `[GAP]` perlu pengukuran nyata |
| Interaksi Ralph × prompt caching | `[UNVERIFIED]` child baru = cache dingin tiap ronde |
| **Tidak ada deteksi tanpa-progres** | `[READ]` — lihat §8.1 |

### 8.1 Temuan tambahan: tidak ada deteksi stagnasi

**Ini gap paling serius yang saya temukan di D13.**

Literatur loop engineering menyebut *no-progress detection* sebagai prinsip wajib `[READ]` `raw/loop/wiki-core-principles.md` §5:

> *"The signature failure mode of a naive loop is that it repeats the same failing action forever... Robust loops carry no-progress detection: if the last several steps produced the same error or left the state unchanged, the loop breaks and escalates rather than burning tokens circling a dead end."*

Contoh implementasi dari sumber:
```python
def has_progress(history, window=3):
    recent = history[-window:]
    return len(set(r.output for r in recent)) > 1   # False = stuck
```

**Saya cek DSH. Tidak ada.** `[READ]` — grep `identical|no progress|stagnat|stuck|unchanged|repeat` di kedua berkas → **nol hasil**.

Kondisi berhenti Ralph, lengkap `[READ]` `dsh-tool-ralph/lib/index.js:115-122`:

| Baris | Kondisi |
|---|---|
| 115 | `round-failed` — `agent()` mengembalikan `null` |
| 118 | `complete` — worker **mengklaim** selesai |
| 119 | `blocked` — worker **mengklaim** terhalang |
| 122 | `budget-limited` — `maxRounds` habis |

Kondisi berhenti goal driver `[READ]`:

| Baris | Kondisi |
|---|---|
| 125-128 | `roundsStarted >= maxGoalRounds` → `block()` |
| 159 | kegagalan tertentu → `block()` |
| 317 | kegagalan tertentu → `block()` |

**Yang tidak ada di keduanya:** "ronde N menghasilkan laporan yang sama persis dengan ronde N−1" → berhenti.

**Akibat nyata.** `[COMPUTED]` Kalau worker terus mengembalikan `status: continue` dengan `nextSteps` yang sama, Ralph akan berjalan sampai **256 ronde**. Tiap ronde = satu child baru = satu prompt prefix dibayar penuh tanpa cache hit. Kalau prefix 8.000 token, itu 2.048.000 token prefix terbuang untuk loop yang tidak bergerak.

**Mengapa ini bisa terjadi meski worker "jujur":** worker segar tiap ronde **tidak tahu** bahwa ronde sebelumnya juga gagal dengan cara yang sama — kecuali handoff memberitahunya. Handoff berisi `summary`, `evidence`, `nextSteps`. Kalau worker membaca "nextSteps: perbaiki X" dan mencoba X lagi, gagal lagi, ia akan melaporkan hal yang sama. Tidak ada yang membandingkan.

**Perbaikan yang mungkin** (belum ada di DSH):
1. Bandingkan handoff ronde N dengan N−1; kalau identik N kali → `blocked`
2. Masukkan riwayat percobaan gagal ke handoff, bukan hanya next steps
3. Turunkan `maxRounds` default untuk tugas tanpa oracle

**Anti-tesis — mungkin ini disengaja.** Argumen pembelaan DSH:
- Ralph adalah **primitive**, bukan kebijakan. Deteksi stagnasi adalah keputusan deployment.
- Model yang sama bisa saja mengulang **dengan sengaja** (misal tes flaky yang perlu 3 percobaan).
- Menambah heuristik berarti menambah jalur berhenti yang tidak bisa dilewati — melanggar prinsip "model-visible means logged" kalau tidak tercatat.

**Tapi:** `maxRounds: 256` default adalah **kebijakan**, bukan primitive. Jadi DSH sudah membuat keputusan kebijakan di sini; pertanyaannya apakah default yang dipilih tepat untuk loop tanpa deteksi stagnasi. Menurut saya tidak — 256 terlalu tinggi untuk loop yang tidak bisa tahu dirinya mandek.

**Status: `[GAP]` — belum diputuskan apakah ini bug atau trade-off.**

**Gap terakhir paling penting.** Ralph membuat child **baru setiap ronde** → tiap child membayar **prompt prefix dari nol**. Kalau prefix 8.000 token dan ada 50 ronde, itu 400.000 token prefix yang dibayar penuh tanpa cache hit.

**Implikasi:** Ralph menukar **pertumbuhan konteks** dengan **cache dingin berulang**. Mana yang lebih murah tergantung rasio harga cache-hit vs cache-miss. **Ini yang harus diukur** (rencana C).

---

## 9. Sumber

- `[READ]` `~/.local/lib/npm/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tool-ralph/lib/index.js`
- `[READ]` `.../dsh-goal-round-driver/lib/index.js`
- `[READ]` `.../dsh-tool-goal/lib/index.js`
- `[READ]` `.../dsh-session-checkpoint-policy/lib/index.js`
- `[READ]` `.../dsh-system-prompt/lib/types/index.d.ts:113-146` — `TOOL_GOAL: 2400`, `TOOL_RALPH: 2700`
- `[READ]` `raw/dsh/docs/glossary.md:23-46`
- `[READ]` `raw/dsh/docs/config-catalog.md:107-137, 4310-4331`
- `[READ]` `raw/dsh/docs/tool-catalog.md:1700-1727`
- `[READ]` `raw/dsh/docs/architecture.md:63, 114`
