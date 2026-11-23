# X3 — MASTERPLAN EKSEKUSI DETAIL: Upgrade DSH v4 ("Ship-Grade Harness")

> **Target Eksekutor Utama (Main Model):** `nine-router/hive/deepseek-ai/deepseek-v4.1-flash-1017`
> **Workspace Eksekusi:** `/home/rafif/Projects/dst-routing-v3`
> **Target Instalasi Plugin:** `/home/rafif/Projects/dsh-routingV2` (via `node v3/install/apply-v3.mjs --apply`)
> **Baseline Wajib Hijau:** `170/170 PASS` (`ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs`)
> **Dokumen Alasan & Riset Pendukung:** [`new/A1-evaluasi-dan-jawaban-strategis.md`](A1-evaluasi-dan-jawaban-strategis.md), [`new/X1-urutan-eksekusi.md`](X1-urutan-eksekusi.md), [`new/P0-RENCANA-guard-anti-pengulangan.md`](P0-RENCANA-guard-anti-pengulangan.md), [`new/X2-orkestrasi-cakupan.md`](X2-orkestrasi-cakupan.md), [`new/V1-adaptasi-video-llm-usage.md`](V1-adaptasi-video-llm-usage.md).

---

## 0. Kontrak Pengawalan Kualitas untuk Eksekutor `deepseek-v4.1-flash-1017`

> **BACA BAGIAN INI SEBELUM MENULIS SATU BARIS KODE PUN.**
> Masterplan ini dirancang khusus agar `hive/deepseek-ai/deepseek-v4.1-flash-1017` menghasilkan kualitas setara Claude Code Pro tanpa jatuh ke 5 jebakan yang terjadi di sesi `tennis-book`.

### 0.1 Enam Aturan Besi Eksekusi (`Operating Envelope`)

1. **Batas Konteks Keras (<120.000 Token per Sesi/Worker):**
   - Jangan pernah memborong seluruh WP-0 sampai WP-6 dalam satu konteks sesi raksasa seperti `tennis-book` (799k token).
   - Kerjakan **1 Work Packet (WP) per subagent worker segar** (`subagent` dengan `provider: "nine-router"`, `model: "hive/deepseek-ai/deepseek-v4.1-flash-1017"`, `run_in_background: true`) **ATAU** jalankan `/handoff` lalu mulai sesi baru tiap selesai 2 WP.
2. **Sumber Kebenaran Kode (`v3/plugin/` vs `~/Projects/dsh-routingV2/`):**
   - **DILARANG** mengedit file `.mjs` langsung di `~/Projects/dsh-routingV2/` karena akan tertimpa oleh installer!
   - Semua modul plugin ditulis di `/home/rafif/Projects/dst-routing-v3/v3/plugin/*.mjs`, didaftarkan di `v3/install/apply-v3.mjs`, lalu dipasang via `node v3/install/apply-v3.mjs --apply` (dengan eskalasi izin tulis ke `~/Projects/dsh-routingV2` saat langkah apply).
3. **Larangan Mutlak Menyentuh Kredensial & Config Luar Tanpa Staging:**
   - **DILARANG KERAS** membaca/menyentuh `~/.config/secrets/`, `~/.9router/`, `~/.dsh/.env`, `~/.dsh/settings.yaml*`, atau baris variabel `GOOGLE_WORKSPACE_*` di `cordis.patch.yml` (baris 34–40).
   - Semua perubahan untuk `~/.dsh/profiles/dsh-tui/cordis.patch.yml`, `~/.dsh/AGENTS.md`, dan `~/.agents/skills/` **WAJIB ditulis lebih dulu di dalam workspace** (`config-patches/` dan `v4/skills/`), diverifikasi skrip tesnya, lalu minta konfirmasi eksplisit user via `ask_user_question` sebelum menyalin/menerapkannya!
4. **Disiplin TDD Merah → Hijau + Mutasi (`statePath: null`):**
   - Setiap fitur/guard di WP-2 dan WP-3 **WAJIB dimulai dengan membuat file tes di `plugin-tests/` yang GAGAL (MERAH) lebih dulu**, baru menulis kode sampai HIJAU.
   - Semua tes wajib memakai `statePath: null` (sesuai `plugin-tests/harness.mjs`) agar tidak pernah mengotori `~/.dsh/routing-guard-state.json` milik mesin nyata.
   - Jika jumlah tes lulus turun di bawah **170**, **HENTIKAN & ROLLBACK** sebelum lanjut!
5. **Cara Memanggil Subagent yang Dijamin 100% Lolos Allowlist Saat Ini:**
   - Sebelum WP-1 diterapkan ke `cordis.patch.yml` dan TUI di-restart, allowlist sesi aktif saat ini **hanya mengizinkan 12 rute berikut** (jangan pernah lupakan `provider: "nine-router"` dan **JANGAN kirim `reasoning_effort` kecuali pada rute `hive/deepseek-ai/deepseek-v4.1-flash-1017`**):
     - Architect / High-Reasoning Review: `{ provider: "nine-router", model: "ag/gemini-4-argon" }`
     - Premium Gatekeeper (hemat kuota, konsolidasi 1× di WP-3 & WP-6): `{ provider: "nine-router", model: "ag/claude-sonnet-5-5" }` *(setelah WP-1 aktif, gunakan `ag/claude-sonnet-4-6` yang kuotanya banyak!)*
     - Routine Adversarial Logic Review: `{ provider: "nine-router", model: "oc/glm-5.3-flash-free" }` (fallback `{ provider: "nine-router", model: "hive/zai-org/glm-5.3-flash" }`)
     - Fast Reader / Vision / SVG: `{ provider: "nine-router", model: "ag/gemini-3.8-flash" }`
     - Fresh Code Worker: `{ provider: "nine-router", model: "hive/deepseek-ai/deepseek-v4.1-flash-1017" }`

### 0.2 Alur Pengawalan Kualitas Saat `deepseek-1017` Mengeksekusi Masterplan Ini

```
[WP-0 Baseline Check]
       │
       ▼
[WP-1 Staging Patch Roster 34 Model & Allowlist] ──► Cek: python3 skrip validator YAML
       │
       ▼
[WP-2 Upgrade Guard Inti (S4b + Repeat-Guard P0 + Dedup State + Fix Review-Gate)]
       ├── 1. Tulis tes MERAH dulu (p0-repeat, g10-hints, g5-dedup)
       ├── 2. Implementasi di v3/plugin/ + update apply-v3.mjs
       ├── 3. Jalankan suite -> WAJIB >= 190 PASS (0 FAIL)
       └── 4. GATE REVIEW #1: Subagent `oc/glm-5.3-flash-free` (atau `hive/zai-org/glm-5.3-flash`) audit race/edge-case
       │
       ▼
[WP-3 Bangun `protocol-router.mjs` (Auto-Skill, Prompt-to-Spec, `/grill-me` Gate, Stop Guard)]
       ├── 1. Tulis tes MERAH dulu (`p1-protocol-router.test.mjs`)
       ├── 2. Implementasi menggunakan seam terverifikasi (`agent/pre-step`, `agent/turn-stopping`, `commands`)
       ├── 3. Jalankan suite -> WAJIB >= 205 PASS (0 FAIL)
       └── 4. GATE REVIEW #2: Subagent `ag/gemini-4-argon` audit arsitektur event Cordis & cache-safety (S1)
       │
       ▼
[WP-4 Distilasi Skills (`ship-protocol` + `ui-craft`) & Perampingan `AGENTS.md`]
       ├── 1. Bangun di `v4/skills/` + `config-patches/`
       ├── 2. Verifikasi semua path CLI Python absolut (`search.py` & `REFERENCE-INDEX.md`) jalan nyata!
       └── 3. GATE REVIEW #3: Subagent `ag/claude-sonnet-5-5` (1 pass terkonsolidasi!) review kualitas instruksi skill & anti-overlap
       │
       ▼
[WP-5 Skrip `dream-audit.py` + WP-6 Apply Terkontrol & Verifikasi End-to-End]
```

---

## 1. Peta Arsitektur DSH v4 & Daftar Berkas yang Dibangun/Diubah

```text
/home/rafif/Projects/dst-routing-v3/
├── v3/
│   ├── plugin/
│   │   ├── family.mjs              [MODIFIKASI KECIL] Pastikan seluruh 34 model terpetakan keluarganya (deepseek/glm/gemini/claude/other)
│   │   ├── dispatch-guard.mjs      [MODIFIKASI] Tambah normalisasi saran model ID & validasi pre-check `update_goal`/`create_goal` (S4b)
│   │   ├── review-gate.mjs         [MODIFIKASI] Bebaskan test-runner/log check dari false-positive `writesSince > 0`; dukung UI/Copy gate
│   │   ├── persistence.mjs         [MODIFIKASI] Dedup Map `writes`/`reviews` (57.026 -> <700) + SHA-256 concurrency hash (Mukta V1)
│   │   ├── repeat-guard.mjs        [BARU - WP-2B] P0 Guard anti-pengulangan berbasis `(sessionId, tool, errorSignature)` ambang 4
│   │   ├── protocol-router.mjs     [BARU - WP-3] Auto-Skill Router, Prompt-to-Spec Expander, `/grill-me` Gate, `/ship`/`/grill`/`/spec`, & Stop Guard
│   │   └── controller.mjs          [MODIFIKASI] Integrasikan `repeat-guard` & `readiness-gate` ke rantai `tools.guard`
│   └── install/
│       └── apply-v3.mjs            [MODIFIKASI] Salin `repeat-guard.mjs` & `protocol-router.mjs` dan pasang wiring `protocolRouter(ctx)` ke `dsh-routingV2/index.js`
├── v4/
│   ├── skills/
│   │   ├── ship-protocol/
│   │   │   └── SKILL.md            [BARU - WP-4A] Protokol Induk Terpadu (Matt Pocock + Superpowers + DSH 34-Model Roster, bebas OpenCode!)
│   │   └── ui-craft/
│   │       └── SKILL.md            [BARU - WP-4B] Leburan tunggal `better-ui` + `ui-ux-pro-max` + ADR-0006 + Grounded Copy (path absolut!)
│   └── install-v4-configs.mjs      [BARU - WP-6] Installer idempoten ber-backup otomatis (dry-run default, `--apply` setelah izin user)
├── config-patches/
│   ├── 01-cordis-tui-v4-models.yml [BARU - WP-1] Blok pengganti aman `models` & `allowedModels` (tanpa menyentuh bagian MCP/env!)
│   ├── 02-global-agents-v4.md      [BARU - WP-4C] `~/.dsh/AGENTS.md` versi ramping (~5 KB, selaras 34 model & `oc/*`)
│   └── 03-disable-duplicate-ui.md  [BARU - WP-4B] Patch frontmatter `disable-model-invocation: true` untuk `ui-ux-pro-max` & `better-ui` mentah
├── plugin-tests/
│   ├── p0-repeat.test.mjs          [BARU - WP-2B] Tes regresi kasus nyata `b8ab8a8e` (4x `update_goal` beda argumen, error sama)
│   ├── g10-s4b-hints.test.mjs      [BARU - WP-2A] Tes pesan korektif `update_goal`, `create_goal`, & salah prefix model `subagent`
│   └── p1-protocol-router.test.mjs [BARU - WP-3] Tes intent router, cache-safe suffix injection, readiness gate, & bounded stop guard
└── research/agentic-deepdive/raw/measure/
    └── dream-audit.py              [BARU - WP-5] Pipeline batch mingguan "Dreaming" lintas-sesi
```

---

## 2. Rincian Cara & Bagaimana Per Work Packet (WP-0 s/d WP-6)

---

### WP-0: Pre-Flight Baseline & Diagnostik Cepat (`15 menit`, Risiko = Nol)

**Tujuan:** Memastikan titik berangkat 100% bersih dan mengunci metrik *before* agar perubahan bisa dibuktikan secara ilmiah (`M4`).

**Langkah Eksekusi:**
1. Jalankan verifikasi baseline plugin & sinkronisasi installer:
   ```bash
   ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs
   node v3/install/apply-v3.mjs
   ```
   *Kriteria Lulus:* `pass 170, fail 0`, dan `apply-v3.mjs` mencetak `nothing to do — installation is current` (exit code 2).
2. Rekam angka *before* untuk rapor kegagalan tool & ukuran `routing-guard-state.json`:
   ```bash
   mkdir -p v4/evidence
   python3 research/agentic-deepdive/raw/measure/nilai-tool.py > v4/evidence/before-nilai-tool.txt
   python3 -c "import json,os; p=os.path.expanduser('~/.dsh/routing-guard-state.json'); d=json.load(open(p)); print('size:', os.path.getsize(p), 'writes:', len(d.get('writes',[])), 'reviews:', len(d.get('reviews',[])))" > v4/evidence/before-state-size.txt
   cat v4/evidence/before-state-size.txt
   ```

---

### WP-1: Penyelarasan Roster 34 Model, Allowlist Subagent, & Perbaikan Jebakan `reasoningEfforts`

**Masalah yang Diselesaikan:**
1. `ag/claude-sonnet-4-6` (kuota **banyak**!), `zd/claude-sonnet-5-5`, `ag/gemini-4-argon-high`, `ag/gemini-3.8-flash-high`, `ag/gemini-3.7-flash-high`, dan `oc/muse-spark-1.3-contributor-free` saat ini **terkunci di luar `allowedModels`** pada `~/.dsh/profiles/dsh-tui/cordis.patch.yml`!
2. `cordis.patch.yml` saat ini memasang `reasoningEfforts` pada `ag/gemini-*` dan `ag/claude-*`, yang menjebak model untuk mengirim parameter `reasoning_effort` lalu diblokir `effortContractGuard` (112× gagal di `O2`!).

**Cara & Bagaimana Mengerjakannya:**

#### Langkah 1.1 — Pastikan Deteksi Keluarga Model di `v3/plugin/family.mjs` Lengkap
1. Baca `v3/plugin/family.mjs` dan `plugin-tests/g0-family.test.mjs`.
2. Pastikan fungsi `family(modelId)` mengenali secara deterministik seluruh rute dari tabel 34 model:
   - `deepseek`: semua `hive/deepseek-*`, `oc/deepseek-*`, `ocp/deepseek-*`
   - `glm`: semua `hive/zai-org/glm-*`, `oc/glm-*`, `ocp/glm-*`
   - `gemini`: semua `ag/gemini-*`, `zd/gemini-*` (termasuk `argon-high/medium/low`, `3.8/3.7/3.6-flash-high/medium/low`)
   - `claude`: semua `ag/claude-*`, `zd/claude-*` (termasuk `sonnet-4-6`, `opus-4-6-thinking`, `sonnet-5-5-high/medium/low`, `opus-5-5-high/medium/low`)
   - `mimo`: `oc/mimo-*`, `mmf/mimo-*`
   - `muse`: `oc/muse-spark-*`
   - `nemotron`: `oc/nemotron-*`
3. Tambahkan unit test di `plugin-tests/g0-family.test.mjs` untuk semua ID baru tersebut (tes merah jika ada yang jatuh ke `UNKNOWN_FAMILY`, lalu hijaukan).

#### Langkah 1.2 — Tulis Patch Aman `config-patches/01-cordis-tui-v4-models.yml`
> **PERINGATAN KEAMANAN:** Jangan pernah menyalin baris 1–42 dari `~/.dsh/profiles/dsh-tui/cordis.patch.yml` ke dalam workspace karena ada konfigurasi MCP `google_workspace`! Buat skrip Python/Node patcher di `v4/install-v4-configs.mjs` yang **hanya memodifikasi objek YAML `- id: llm-pi-ai` (`providers.nine-router.models`) dan `- id: dsh-tui-subagent-model-selection-settings` (`config.allowedModels`)** secara bedah presisi di memori tanpa pernah mencetak/mengubah blok `insert` MCP!

Spesifikasi eksak perubahan pada `cordis.patch.yml`:
1. **Hapus properti `reasoningEfforts`** dari semua model `ag/*`, `zd/*`, dan `oc/*` di dalam `llm-pi-ai`! Pertahankan `reasoningEfforts` **HANYA** pada `hive/deepseek-ai/deepseek-v4.1-flash-1017` (satu-satunya rute dengan `thinkingEffortSupported: true` di `nine-api models`). Untuk mengatur level thinking Gemini/Claude, gunakan ID model ber-suffix (`ag/gemini-4-argon-high`, `ag/gemini-3.8-flash-high`, `ag/claude-sonnet-5-5-high`, `ag/claude-opus-5-5-high`).
2. **Daftarkan model-model kunci ke `llm-pi-ai` DAN `dsh-tui-subagent-model-selection-settings.config.allowedModels`:**
   ```yaml
   allowedModels:
     # T0: Main Conductor & Primary Builder (Kuota: banyak)
     - { provider: nine-router, model: hive/deepseek-ai/deepseek-v4.1-flash-1017 }
     # T1: Multimodal, Vision, Reader & SVG Author (Kuota: sangat banyak)
     - { provider: nine-router, model: ag/gemini-3.8-flash }
     - { provider: nine-router, model: ag/gemini-3.8-flash-high }
     - { provider: nine-router, model: ag/gemini-3.8-flash-medium }
     - { provider: nine-router, model: ag/gemini-3.7-flash-high }
     # T2: System & UI Architect (Kuota: medium-banyak)
     - { provider: nine-router, model: ag/gemini-4-argon }
     - { provider: nine-router, model: ag/gemini-4-argon-high }
     - { provider: nine-router, model: ag/gemini-4-argon-medium }
     # T3: Routine Cross-Family Logic/SQL Reviewer (Kuota: banyak)
     - { provider: nine-router, model: hive/zai-org/glm-5.3-flash }
     # T4: Product, UI/UX, Copywriting & Code Gatekeeper (sonnet-4-6 = BANYAK!)
     - { provider: nine-router, model: ag/claude-sonnet-4-6 }
     - { provider: nine-router, model: ag/claude-sonnet-5-5 }
     - { provider: nine-router, model: ag/claude-sonnet-5-5-high }
     - { provider: nine-router, model: zd/claude-sonnet-5-5 }
     # T5: Final Authority — Scarce, Max 1x Pre-Release / Security Critical
     - { provider: nine-router, model: ag/claude-opus-5-5 }
     - { provider: nine-router, model: ag/claude-opus-5-5-high }
     - { provider: nine-router, model: ag/claude-opus-4-6-thinking }
     # T6: Unlimited Free Pool (oc/* via 9Router)
     - { provider: nine-router, model: oc/deepseek-v4.1-flash-free }
     - { provider: nine-router, model: oc/glm-5.3-flash-free }
     - { provider: nine-router, model: oc/mimo-v2.6-flash-free }
     - { provider: nine-router, model: oc/muse-spark-1.3-contributor-free }
     - { provider: nine-router, model: oc/muse-spark-1.2-contributor-free }
     - { provider: nine-router, model: oc/nemotron-3.5-super-vl-free }
     - { provider: nine-router, model: oc/nemotron-3.5-lightning-free }
     - { provider: nine-router, model: oc/union-alpha }
     - { provider: nine-router, model: oc/jev-1.13-free }
     - { provider: nine-router, model: oc/big-pickle }
   ```
3. **Opsional namun disarankan di `cordis.patch.yml`**: Tambahkan `- id: dsh-tool-ralph` (`name: '@deepseek-ai/dsh-tool-ralph'`) jika belum di-mount (`O1` §5.4) agar `ralph` tersedia saat dibutuhkan untuk grinding >20 ronde!

#### Langkah 1.3 — Perbarui `ROSTER` di `dsh-routingV2/index.js` (Lewat Anchor `v3/install/apply-v3.mjs`)
Tambahkan role eksplisit tanpa merusak tes lama (`m1-oc-migration.test.mjs` tetap menuntut `HIVE_WORKER`, `OCP_WORKER`, `OCP_REVIEWER`, dll. tetap di-export!):
- `architect`: `{ provider: 'nine-router', model: 'ag/gemini-4-argon-high' }` (fallback `ag/claude-sonnet-4-6`)
- `product_gate`: `{ provider: 'nine-router', model: 'ag/claude-sonnet-4-6' }` (fallback `ag/claude-sonnet-5-5`, `zd/claude-sonnet-5-5`) — **bukan lagi *opt-in manual*, melainkan otomatis wajib untuk UI/UX, Copywriting, dan Pre-Ship Gate!**
- `svg_author`: `{ provider: 'nine-router', model: 'ag/gemini-3.8-flash-high' }`

---

### WP-2: Upgrade Guard Inti di `v3/plugin/` (Menutup Kebocoran `O1`, `O2`, `P0`, & Friksi `tennis-book`)

Kerjakan dalam 4 sub-langkah berurutan, masing-masing **Tes Merah → Kode → Tes Hijau**:

#### Sub-WP 2A: Panduan Korektif Instan (`S4b` On-Demand Feedback — Hemat 10–20% Kegagalan!)
1. **Tulis Tes Merah (`plugin-tests/g10-s4b-hints.test.mjs`):**
   - Kasus 1: `update_goal` dipanggil dengan `{ goal_id: "g1", revision: 1, action: "blocked", objective: "x", blocked_reason: "y" }` → harus langsung ditolak guard dengan pesan eksplisit:
     `Invalid update_goal payload: omit "objective" and "max_goal_rounds" when action is "blocked" (they are only allowed when action === "edit"). Retry with ONLY: { goal_id, revision, action: "blocked", blocked_reason }.`
   - Kasus 2: `create_goal` dipanggil dari sesi yang memiliki `session.header.origin === 'subagent'` → ditolak dengan pesan:
     `create_goal is only permitted on the root human-facing agent. Do not call create_goal from a subagent; complete your assigned packet and return findings to the parent.`
   - Kasus 3 (**Kasus Nyata `tennis-book` `ff8f54a7` `seq 3284–3347`**): `subagent` dipanggil dengan `model: "claude-sonnet-5-5"` (tanpa prefix `ag/` atau tanpa `provider: "nine-router"`), atau `model: "gemini-4-argon"`, atau `model: "zai-org/glm-5.3-flash"` → ditolak di preflight dengan pesan yang **langsung menyebutkan pasangan tepat**:
     `Invalid subagent route. Supply BOTH provider: "nine-router" and the full prefixed model id — did you mean { provider: "nine-router", model: "ag/claude-sonnet-5-5" } (or "ag/claude-sonnet-4-6" for high-quota product/UI review)?`
2. **Implementasi:** Tambahkan fungsi murni `evaluateToolContractHints(exec)` di `v3/plugin/dispatch-guard.mjs` dan panggil di awal rantai `v3/plugin/controller.mjs`.

#### Sub-WP 2B: `v3/plugin/repeat-guard.mjs` (`P0` Anti-Pengulangan — Blokir Kegagalan Identik ke-4)
1. **Tulis Tes Merah (`plugin-tests/p0-repeat.test.mjs`)** sesuai spesifikasi `new/P0-RENCANA-guard-anti-pengulangan.md`:
   - Skenario Regresi Wajib (`b8ab8a8e`): 3 panggilan `update_goal` gagal berturut-turut dengan `blocked_reason` **berbeda-beda** setiap kali namun menghasilkan teks error yang sama → panggilan ke-1, ke-2, ke-3 lolos ke eksekusi; panggilan ke-4 **DIBLOKIR** oleh `repeat-guard` dengan pesan pemulihan!
   - Skenario Reset: Jika panggilan ke-2 sukses (`!isError`), penghitung signature tersebut di-reset ke `0`.
   - Skenario Pengecualian Daftar Putih: Tool pencarian/eksplorasi seperti `read`, `glob`, `grep`, `bash` (test runner yang sedang diperbaiki), dan `web_fetch` **dikecualikan** agar TDD merah→hijau tidak pernah terblokir salah sasaran! Cakupan default: `['update_goal', 'create_goal', 'subagent', 'subagent_fork', 'send_message', 'edit', 'write']`.
   - Skenario Isolasi Sesi: Kegagalan di `session-A` tidak memengaruhi `session-B`.
2. **Implementasi `v3/plugin/repeat-guard.mjs`:**
   ```javascript
   // Struktur inti v3/plugin/repeat-guard.mjs
   export const REPEAT_GUARDED_TOOLS = new Set([
     'update_goal', 'create_goal', 'subagent', 'subagent_fork',
     'send_message', 'edit', 'write'
   ]);

   export function normalizeErrorSignature(toolName, rawErrorText) {
     const clean = String(rawErrorText || '')
       .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '<uuid>')
       .replace(/\b\d+\b/g, '<n>')
       .trim()
       .slice(0, 160);
     return `${toolName}::${clean}`;
   }
   ```
   - Sediakan `RepeatTracker` dengan metode `recordResult({ sessionId, toolName, isError, errorText })` (dipanggil dari `ctx.on('tools/result', ...)` di `index.js`) dan `check({ sessionId, toolName, mode = 'block', maxFreeAttempts = 3 })` (dipanggil dari `controller.mjs`).
   - Wajib mencatat setiap penolakan/peringatan ke `guardLedger` (`T_S5_log`).

#### Sub-WP 2C: Perbaikan False-Positive `v3/plugin/review-gate.mjs`
1. Baca `v3/plugin/review-gate.mjs:195-225` dan `plugin-tests/g2-review.test.mjs` (pastikan semua tes `g2-review` yang sudah ada tetap hijau!).
2. Tambahkan pengecualian sempit untuk *pure command/test execution check*: jika `writesSince > 0` tetapi `description` secara eksplisit adalah eksekusi runner mekanis (misal `"Run test suite and report exit code"` dengan verba `run`/`execute` tanpa kata `review`/`audit`/`critique`/`sign-off`), jangan paksa blokir `SAME_FAMILY`. Namun untuk semua `review`/`audit`/`critique`/`UI check`/`verify implementation`, **pertahankan blokir `SAME_FAMILY` 100% ketat**!

#### Sub-WP 2D: Dedup State & Concurrency Hash di `v3/plugin/persistence.mjs` (`O1` Bug 89×)
1. **Tulis Tes Merah di `plugin-tests/g5-persistence.test.mjs`:**
   - Simulasikan state berisi 5.000 entri `writes` duplikat untuk 3 `sessionId` yang sama → setelah `pruneSnapshot()` / merge `StateStore`, hanya tersisa **maksimal 1 entri per `sessionId`** dengan nilai `count` tertinggi (`Math.max`), dan sesi yang tidak aktif >24 jam (berdasarkan timestamp `updatedAt`) dibersihkan, sementara sesi aktif **TIDAK PERNAH ter-reset hitungannya**!
2. **Implementasi di `v3/plugin/persistence.mjs`:**
   - Saat membaca dan me-merge snapshot disk sebelum menyimpan: reduksi array `writes` dan `reviews` menggunakan `Map<rootSessionId, { count, updatedAt }>`.
   - Tambahkan pemeriksaan SHA-256 (`node:crypto` `createHash('sha256')`) atas isi file saat load vs sebelum merge-write (pola *Concurrency Hash* Lamis Mukta `V1` §5.5): jika file di disk berubah oleh proses lain di tengah jalan, baca ulang & merge Map secara deterministik sebelum menulis ke file `.tmp` + `renameSync`.

---

### WP-3: Bangun `v3/plugin/protocol-router.mjs` (Otak Otomatisasi Skills, `/grill-me`, Prompt-to-Spec, & Anti-`"Lanjut"`)

**Inilah jantung transformasi pengalaman kerja Anda di DSH v4.** Modul ini bekerja di atas seam resmi DSH yang sudah diverifikasi pada runtime `v0.2.0-rc.2` (`dsh-hooks-claude-code/lib/index.js:230-307` & `dsh-command-goal/lib/index.js`).

#### 3.1 Empat Seam Native yang Dipakai `protocol-router.mjs`

1. **`ctx.on('agent/pre-step', async ({ agent, messages, turn, signal }, next) => ...)` — Cache-Safe Auto-Router & Prompt-to-Spec Injector**
   - **Guard Subagent:** Jika `agent?.session?.header?.origin === 'subagent'`, langsung `return next();` (subagent hanya menerima paket tugas dari induk, nol bloat!).
   - **Deteksi Pesan Baru Manusia:** Periksa apakah `messages` mengandung pesan `role === 'user'` dari manusia (bukan sekadar `<system-reminder>` atau `Current runtime context`).
   - **Klasifikator Intent Deterministik (<1 ms, 0 LLM cost):**
     | Intent | Ciri Kata Kunci / Pola Prompt | Injeksi Suffix | Readiness Gate Pra-Write `src/`? |
     |---|---|---|---|
     | `TRIVIAL_QA` | Pertanyaan pendek baca/status/jelaskan (`apa itu`, `jelaskan`, `baca`, `cek status`) tanpa kata kerja buat/ubah | **0 token (tidak menyuntikkan apa pun!)** | Tidak |
     | `BUGFIX` | `error`, `bug`, `gagal`, `fix`, `benerin`, `500`, `crash`, `kenapa tidak jalan`, stacktrace | Kontrak ringkas `diagnosing-bugs` + `tdd` (reproduksi merah → fix surgical → regresi hijau, **tanpa `/grill-me`**) | Tidak |
     | `UI_OR_REDESIGN` | `ui`, `ux`, `tampilan`, `desain`, `warna`, `landing`, `halaman`, `slop`, `layout`, `hero`, `grid`, `responsive`, `css`, `svg`, `3d` | Kontrak `ui-craft` + `ship-protocol` + Readiness Grill + wajib SVG `ag/gemini-3.8-flash-high` + wajib Gate `ag/claude-sonnet-4-6` | **YA** (wajib `ask_user_question` atau `ACTIVE-SPEC.md` ada sebelum edit `src/`) |
     | `FULLSTACK_BUILD` | `buatkan`, `bikin`, `bikinin`, `bangun`, `sistem`, `website`, `aplikasi`, `app`, `prd`, `/ship` | Kontrak Penuh **Prompt-to-Spec Compiler**: Repo Scan → 1-Round `/grill-me` Readiness → `docs/spec/ACTIVE-SPEC.md` → Architect (`ag/gemini-4-argon-high` / `ag/claude-sonnet-4-6`) → Fresh Slice Workers (`deepseek-1017`) → Dual Gate | **YA** |
     | `BACKEND_FEATURE` | `api`, `endpoint`, `database`, `supabase`, `sql`, `migrasi`, `cron`, `export`, `auth` | Kontrak `ship-protocol` + `codebase-design` + `tdd` + Review `oc/glm-5.3-flash-free` / `hive/zai-org/glm-5.3-flash` | Hanya jika belum jelas skemanya |
     | `AUDIT_DEPLOY` | `security`, `audit`, `aman`, `kerentanan`, `deploy`, `vercel`, `cloud run`, `docker`, `siap rilis` | Kontrak `security-audit` + prod build check + Gate `ag/claude-sonnet-4-6` / `ag/claude-sonnet-5-5-high` | Tidak (read-only dulu) |
   - **Cara Menyuntikkan Tanpa Merusak KV Cache (`S1 Prefix stabil`):**
     ```javascript
     const downstream = await next();
     if (!directiveText || downstream.kind !== 'enter') return downstream;
     const suffixMsg = {
       role: 'user',
       content: [{ type: 'text', text: directiveText }],
       source: { kind: 'user' } // atau custom source terdaftar
     };
     return {
       ...downstream,
       messages: [...downstream.messages, suffixMsg]
     };
     ```
     *(Catatan untuk `deepseek-1017`: periksa eksak helper `createUserMessage` dari `@deepseek-ai/dsh-llm` seperti di `dsh-hooks-claude-code/lib/index.js:3,210-217` agar tipe pesan 100% sesuai skema `SessionEventMap` DSH!)*

2. **Isi Kontrak `Prompt-to-Spec & /grill-me Readiness` yang Disuntikkan Saat `FULLSTACK_BUILD` / `UI_OR_REDESIGN` (~230 Token):**
   ```text
   <dsh-protocol intent="FULLSTACK_OR_UI">
   MANDATORY EXECUTION PROTOCOL (auto-routed):
   1. SKILLS: Call `skill` for `ship-protocol` (and `ui-craft` if touching UI/copy). Never load both `ui-ux-pro-max` and `better-ui` together.
   2. STAGE 0 — REPO SCAN & 1-ROUND READINESS GRILL (BEFORE ANY `write`/`edit` TO `src/` OR `app/`):
      - Inspect existing `HANDOFF.md`, `AGENTS.md`, `docs/spec/ACTIVE-SPEC.md`, `assets/`, and `.git` (plan `git init` if missing).
      - If `docs/spec/ACTIVE-SPEC.md` does NOT yet lock the current request, call `ask_user_question` ONCE (3–5 concise option cards) covering unresolved items:
        (a) Visual Theme & Layout Density (propose 2–3 concrete archetypes, mobile-first compactness),
        (b) Design References & Existing Brand Assets in repo (NEVER invent fake text monograms or use emoji icons),
        (c) Asset Mode: Rich 2D Custom SVG via subagent `nine-router` + `ag/gemini-3.8-flash-high` (Recommended) vs Interactive 3D vs Minimal,
        (d) Grounded Copy & Real Data Boundaries (zero unverified marketing/facility claims).
   3. STAGE 1 — SPEC COMPILATION & ARCHITECT:
      - Translate the user's short prompt + answers into `docs/spec/ACTIVE-SPEC.md` (Goal, Visual/Copy Rules, Vertical Slices S1..Sn, Deterministic Oracle commands).
      - For multi-slice architecture/DB/UI systems, run 1 Architect pass on `ag/gemini-4-argon-high` or `ag/claude-sonnet-4-6` (omit `reasoning_effort`!).
   4. STAGE 2 — FRESH SLICE EXECUTION & DUAL GATE:
      - Delegate large slices (>40 steps) to fresh `hive/deepseek-ai/deepseek-v4.1-flash-1017` workers so parent context stays <120k.
      - Before claiming completion: run deterministic checks (`typecheck`, `lint`, `test`, `build`, real Puppeteer 390px+1440px check) AND 1 consolidated Product/UI/Copy review on `ag/claude-sonnet-4-6` (plus `oc/glm-5.3-flash-free` for SQL/logic).
   </dsh-protocol>
   ```

3. **Pre-Write Readiness Gate di `tools.guard` (Mencegah Agen Nyelonong Ngoding `src/` Tanpa Spec/Grill):**
   - Lacak per `rootSessionId`:
     - `askedUserOrHasSpec`: bernilai `true` jika di sesi ini agen sudah memanggil `ask_user_question`, **ATAU** file `docs/spec/ACTIVE-SPEC.md` sudah ada di workspace, **ATAU** user menulis kata kunci eksplisit `"langsung eksekusi tanpa tanya"` / `"skip grill"`.
   - Jika sesi ber-intent `FULLSTACK_BUILD` / `UI_OR_REDESIGN` memanggil `write` atau `edit` ke path di bawah `src/` atau `app/` saat `askedUserOrHasSpec === false`:
     - Kembalikan 1× penolakan edukatif (`readinessGate`):
       `Pre-Execution Readiness Gate: Before writing application code in src/ or app/, complete Stage 0: either call ask_user_question (1 round: UI theme/density, references/brand assets, 2D Gemini SVG vs 3D, copy facts) OR write docs/spec/ACTIVE-SPEC.md if the user already specified all constraints.`
     - *(Penting: menulis ke `docs/spec/ACTIVE-SPEC.md` atau `design-system/.../MASTER.md` **DIIZINKAN** sehingga agen selalu punya jalan keluar deterministik tanpa pernah deadlock!)*

4. **Bounded Anti-`"Lanjut"` Stop Guard di `ctx.on('agent/turn-stopping', ...)`:**
   - Lacak dari `ctx.on('tools/result', ...)`:
     - Daftar `todos` terakhir dari panggilan `todo_write` di sesi ini (`hasInProgressTodo = todos.some(t => t.status === 'in_progress')`).
     - Apakah di turn ini agen baru saja memanggil `ask_user_question` atau melaporkan blocker eksplisit (`waitingForHuman`).
     - Penghitung `steersInCurrentTurn` (di-reset ke `0` setiap `turn` bertambah; **batas keras `MAX_STEERS_PER_TURN = 2`** agar mustahil terjadi infinite loop!).
   - Saat `agent/turn-stopping` terpanggil pada agen induk: jika `hasInProgressTodo && !waitingForHuman && steersInCurrentTurn < 2`, naikkan counter lalu panggil:
     ```javascript
     agent.steer(createUserMessage({
       content: [{
         type: 'text',
         text: '[Auto-Continue Guard] You still have `in_progress` items in `todo_write` and no pending user question. Continue completing and verifying the active slice (or mark blocked/completed accurately in `todo_write`, and stop any temporary background test servers) before ending the turn.'
       }],
       source: { kind: 'protocol-router' }
     }));
     ```
   - **Efeknya:** Sindrom berhenti di tengah jalan yang memaksa Anda mengetik `"lanjut"` 12 kali di `tennis-book` hilang seketika!

5. **Tiga Slash Command Jalan Pintas di TUI (`ctx.commands.register` + `ctx.tuiCommandTrees.register`):**
   - `/grill <ide singkat>`: Mengirim pesan user terformat ke agen via `invocation.agent.followup(...)` (pola persis `dsh-command-goal/lib/index.js:97`) yang mengunci mode **Wawancara `/grill-me` + Audit Aset + Penyusunan `docs/spec/ACTIVE-SPEC.md`** (tanpa ubah `src/`).
   - `/spec <ide singkat>`: Mengubah prompt 1 kalimat menjadi spesifikasi lengkap `docs/spec/ACTIVE-SPEC.md` + arsitektur *Vertical Slices* dengan bantuan Architect `ag/gemini-4-argon-high` / `ag/claude-sonnet-4-6`.
   - `/ship <ide singkat>`: Menjalankan pipeline penuh dari Stage 0 (`/grill-me` 1 putaran) → Spec → Build per Slice → Browser & Test Oracle → Gate `ag/claude-sonnet-4-6` sampai siap demo!

---

### WP-4: Distilasi & Konsolidasi Katalog Skills + Perampingan `AGENTS.md`

Semua file di WP-4 dibuat di dalam `v4/skills/` dan `config-patches/` terlebih dahulu, lalu diverifikasi.

#### Sub-WP 4A: Buat Skill Induk Terpadu `v4/skills/ship-protocol/SKILL.md` (<4,5 KB)
Skill ini menggantikan `quality-orchestration` lama yang tercemar istilah OpenCode (`@consultant`, `@backup`, `opencode/*`, `task` tool). Isi intinya (padat, nol basa-basi):
1. **Klasifikasi Tugas 4 Kelas**: `Trivial` (langsung jawab) | `Bugfix` (`diagnosing-bugs` + `tdd`, tanpa grill) | `Slice/Backend` (Spec singkat + `codebase-design` + `tdd` + review `oc/glm-5.3-flash-free`) | `Product/UI` (Stage 0 `/grill-me` + `ui-craft` + Architect `ag/gemini-4-argon-high` + Fresh Slice Workers `deepseek-1017` + SVG `ag/gemini-3.8-flash-high` + Gate `ag/claude-sonnet-4-6`).
2. **Aturan `/grill-me` & Kesiapan Pra-Kode (Matt Pocock + Superpowers)**:
   - Scan repo dulu (<15 detik). Jika `git` belum ada di proyek kode, rencanakan `git init` + `.gitignore` di langkah pertama!
   - Tanya **1 putaran padat** via `ask_user_question` hanya untuk hal yang belum terjawab di repo.
   - Tulis `docs/spec/ACTIVE-SPEC.md` (<150 baris) berisi: Objektif, Batasan Klaim Jujur, Arah Visual & Aset, Daftar *Vertical Slices* (`S1..Sn` menembus DB→API→UI→Test), dan Perintah Oracle Deterministik.
3. **Kontrak Delegasi 6-Field (`M3`) & Isolasi Konteks (<120k Token)**:
   - Setiap panggilan `subagent` wajib menyertakan: `(1) Tujuan, (2) Batasan/Larangan, (3) Input file, (4) Format Output, (5) Bukti yang diminta, (6) Batas berhenti`.
   - Wajib `provider: "nine-router"`, `run_in_background: true`, dan **dilarang keras mengirim `reasoning_effort` kecuali ke `hive/deepseek-ai/deepseek-v4.1-flash-1017`**.
4. **Two-Stage Gate & Iron Law Verification (Superpowers)**:
   - **Tahap 1 (Deterministic Oracle):** `typecheck`, `lint`, unit/integration/e2e tests, prod `build`, dan *browser render nyata* (bukan sekadar `curl 200`!) wajib dijalankan dan dibuktikan exit code `0`.
   - **Tahap 2 (Cross-Family Review):** `oc/glm-5.3-flash-free` (atau `hive/zai-org/glm-5.3-flash`) untuk logika/DB; **`ag/claude-sonnet-4-6`** (1 pass terkonsolidasi) untuk UI/UX hierarchy, copywriting, dan kohesi produk.
   - Bersihkan seluruh proses server background sementara sebelum mengakhiri turn!

#### Sub-WP 4B: Buat Skill UI Tunggal `v4/skills/ui-craft/SKILL.md` (<4,8 KB) & Matikan Duplikasi
Skill ini menyatukan poin terbaik `better-ui` + `ui-ux-pro-max` + aturan emas `ADR-0006` + `copy-audit.md`:
1. **Path Absolut Terverifikasi (Anti-Error `.opencode/`!):**
   ```bash
   UI_SEARCH="/home/rafif/.agents/skills/ui-ux-pro-max/scripts/search.py"
   UI_REFS="/home/rafif/.agents/skills/better-ui/REFERENCE-INDEX.md"
   ```
   *(Saat membangun WP-4B, `deepseek-1017` wajib menjalankan `python3 /home/rafif/.agents/skills/ui-ux-pro-max/scripts/search.py "resort tennis booking" --design-system` di bash untuk membuktikan path absolut ini 100% jalan!)*
2. **Alur 5 Langkah Tanpa Kerja Dua Kali:**
   - **Langkah 1 (Referensi Nyata):** Baca 2–3 baris relevan di `$UI_REFS` dan buka `ANALYSIS.md`-nya untuk pola layout & ritme spasi.
   - **Langkah 2 (Design System Tunggal):** Jalankan `$UI_SEARCH "<domain + keywords>" --design-system --persist -p "<Project>" --output-dir "<project-root>"` **tepat satu kali** untuk menghasilkan `design-system/<slug>/MASTER.md`.
   - **Langkah 3 (6 Hukum Anti-AI-Slop dari Forensik `tennis-book`):**
     1. **Pasangan Eksplisit `Surface + Ink`:** Setiap status/badge wajib punya warna latar & warna teks eksplisit yang diuji rasio kontras WCAG AA (≥4.5:1 teks normal, ≥3:1 komponen UI). **Dilarang memakai 1 warna + opacity acak!**
     2. **Tipografi Berperan Ganda:** Pisahkan font Display/Heading (mis. serif editorial atau grotesk tegas, self-hosted via `next/font/local`) dari font UI/Tabel/Angka (`tabular-nums`).
     3. **Kewajiban Aset Asli & Larangan Monogram Palsu:** Jika ada logo/foto merek di `assets/` atau `public/`, **wajib dipakai**. **Dilarang keras** mengarang kotak inisial teks generik (seperti `"TB"`)!
     4. **Kewajiban Vektor SVG & Larangan Emoji UI:** **Dilarang keras** memakai emoji sistem (`🔒 ◔ ▣ 📷`) sebagai ikon antarmuka! Gunakan library ikon resmi proyek atau delegasikan pembuatan set SVG custom bersih (`stroke="currentColor"`, `aria-hidden="true"`) ke subagent `ag/gemini-3.8-flash-high`. Jika user memilih 3D di Readiness Gate, konfirmasi paket 3D via `ask_user_question` dulu.
     5. **Kepadatan Mobile-First & Konsistensi Lintas-Halaman:** Di layar `390×844`, komponen interaktif utama tidak boleh tenggelam di balik deretan baris mati (ringkas otomatis baris `"Tutup"`/kosong!). Halaman `/admin/*` wajib memakai sistem token yang sama dengan halaman publik.
     6. **Grounded Professional Copywriting (Anti-Halu):** Setiap klaim fitur, kecepatan (*"realtime/langsung"*), atau fasilitas fisik **wajib punya sumber di PRD/kode/data**. Hapus kalimat pembanding imajiner (*"tanpa menunggu balasan chat"*) dan jargon promosi kosong.
   - **Langkah 4 (Verifikasi Visual Nyata):** Render di headless browser (`360px`, `390px`, `768px`, `1440px`), cek overflow horizontal (`scrollWidth <= innerWidth`), ukuran target sentuh (`>=44px`), dan semantik ARIA (`role="grid"` wajib punya `role="row"`).
   - **Langkah 5 (Gate `ag/claude-sonnet-4-6`):** Kirim path komponen + token CSS + teks UI ke subagent `ag/claude-sonnet-4-6` untuk kritik visual & bahasa sebelum diserahkan ke user.
3. **De-duplikasi Katalog (`config-patches/03-disable-duplicate-ui.md`):**
   - Tambahkan `disable-model-invocation: true` pada frontmatter `/home/rafif/.agents/skills/ui-ux-pro-max/SKILL.md` (28 KB) dan `/home/rafif/.agents/skills/better-ui/SKILL.md` (5,5 KB), serta ganti isi `quality-orchestration/SKILL.md` agar mengarah ke `ship-protocol`. Dengan demikian:
     - Data & skrip Python di `ui-ux-pro-max/` serta 59 situs di `better-ui/sites/` **tetap utuh 100% di disk** dan dipakai oleh `ui-craft`!
     - Tetapi model **tidak pernah lagi** bingung memilih di antara 2 skill UI atau menyedot 33 KB teks duplikat ke jendela konteks!

#### Sub-WP 4C: Rampingkan Global `AGENTS.md` (`config-patches/02-global-agents-v4.md`)
- Tulis versi bersih `~/.dsh/AGENTS.md` (~5 KB, turun dari 14,4 KB):
  - Pertahankan 100% aturan keamanan **9Router (`nine-api`)**, **Secrets Policy**, **Safety & Mandatory Confirmation for Installations**, **Graphify**, dan **Handoff**.
  - Perbarui bagian **Adaptive Model Orchestration** agar 100% sinkron dengan tabel 34 model Anda (`hive/deepseek-ai/deepseek-v4.1-flash-1017` sebagai Main Conductor/Builder, `ag/gemini-3.8-flash-high` untuk Reader/Vision/SVG, `ag/gemini-4-argon-high` untuk Architect, `oc/glm-5.3-flash-free` / `hive/zai-org/glm-5.3-flash` untuk Routine Logic Gate, **`ag/claude-sonnet-4-6`** untuk Product/UI/Copy Gate, `ag/claude-sonnet-5-5-high` untuk Hard Escalation, dan `ag/claude-opus-5-5-high` khusus otoritas terakhir; hapus semua penyebutan `ocp/*` yang sudah digantikan `oc/*`!).

---

### WP-5: Pipeline Batch `dream-audit.py` Lintas-Sesi (`X1` Fase 4 / `V1` Mukta)

**Tujuan:** Agar Anda punya "radar kesehatan otomatis" yang mendeteksi jika ke depan ada error tool berulang, kebocoran state, atau pembengkakan konteks tanpa harus mengaudit manual ribuan sesi.

**Langkah Implementasi:**
1. Buat `/home/rafif/Projects/dst-routing-v3/research/agentic-deepdive/raw/measure/dream-audit.py` (read-only terhadap `~/.dsh/sessions` dan `~/.dsh/routing-guard-ledger.jsonl`).
2. Skrip ini mengeksekusi pengukuran dalam <15 detik dan menulis laporan ringkas `research/agentic-deepdive/DREAMING-LATEST.md` yang memuat:
   - Top 5 signature error berulang ≥3× minggu ini,
   - Rapor laju gagal tool orkestrasi (`subagent`, `update_goal`, `send_message`),
   - Distribusi model yang dipakai sesi anak (memastikan `ag/claude-sonnet-4-6` & `ag/gemini-3.8-flash*` terpakai proporsional dan kuota `opus` aman),
   - Ukuran & jumlah entri `routing-guard-state.json`,
   - Cache hit rate & sesi yang menembus konteks >150k token (alarm *Context Rot*!).

---

### WP-6: Installer Terkendali (`v4/install-v4-configs.mjs`), Uji End-to-End, & Penerimaan Akhir

1. **Bangun `v4/install-v4-configs.mjs`:**
   - Default tanpa argumen = **`--dry-run`** (menampilkan diff ringkas apa yang akan dipasang ke `~/Projects/dsh-routingV2`, `~/.agents/skills/`, `~/.dsh/AGENTS.md`, dan `~/.dsh/profiles/dsh-tui/cordis.patch.yml`, tanpa menulis 1 byte pun!).
   - Saat dijalankan dengan `--apply` (HANYA setelah user menyetujui via `ask_user_question`!):
     1. Membuat backup ber-timestamp untuk setiap file target (`*.bak-v4-<timestamp>`),
     2. Menjalankan `node v3/install/apply-v3.mjs --apply`,
     3. Memasang `ship-protocol` & `ui-craft` ke `~/.agents/skills/` serta menandai `disable-model-invocation: true` pada `ui-ux-pro-max` & `better-ui` lama,
     4. Memperbarui blok `models` & `allowedModels` di `~/.dsh/profiles/dsh-tui/cordis.patch.yml` secara presisi (mempertahankan blok MCP baris 1–42 tidak tersentuh!) lalu memvalidasi sintaks YAML-nya dengan Python `yaml.safe_load`,
     5. Menjalankan kompresi dedup pertama pada `~/.dsh/routing-guard-state.json`.
2. **Gate Penerimaan Akhir (Wajib Lulus Semua Sebelum Lapor Selesai):**
   - [ ] `ROUTING_PLUGIN=~/Projects/dsh-routingV2/index.js node plugin-tests/run.mjs` → **≥ 205/205 tes LULUS (0 gagal)**, termasuk:
     - `p0-repeat.test.mjs` (blokir pengulangan ke-4 kasus `b8ab8a8e`),
     - `g10-s4b-hints.test.mjs` (koreksi instan `update_goal`, `create_goal`, dan prefix model `subagent`),
     - `g5-persistence.test.mjs` (dedup Map `writes`/`reviews` + SHA-256 hash),
     - `p1-protocol-router.test.mjs` (0 token pada `TRIVIAL_QA`, suffix cache-safe pada `FULLSTACK_BUILD`/`UI_OR_REDESIGN`, pre-write readiness gate, dan bounded `turn-stopping` maks 2× steer).
   - [ ] Uji mutasi cepat: matikan 1 baris kunci di `repeat-guard.mjs` dan `protocol-router.mjs` di memori tes → pastikan tes benar-benar MERAH, lalu kembalikan HIJAU.
   - [ ] CLI `ui-craft` terbukti berjalan tanpa error path `.opencode/`:
     `python3 /home/rafif/.agents/skills/ui-ux-pro-max/scripts/search.py "tennis court resort booking" --design-system` → exit code `0`.
   - [ ] Ukuran `~/.dsh/routing-guard-state.json` turun dari ~4,8 MB (57.026 entri) menjadi **< 100 KB (< 700 entri)**.
   - [ ] **Final Cross-Family Review:** Jalankan 1 pass subagent review pada `ag/claude-sonnet-5-5` (atau `ag/claude-sonnet-4-6` setelah restart) untuk memverifikasi seluruh diff WP-1 s/d WP-6 sebelum menyerahkan laporan akhir & memperbarui `HANDOFF.md`.

---

## 3. Cara Anda Menjalankan Eksekusi Masterplan Ini dengan `deepseek-1017`

Ketika Anda beralih kembali ke model utama **`hive/deepseek-ai/deepseek-v4.1-flash-1017`** (effort `high`), Anda cukup menyalin **satu prompt singkat** ini ke sesi baru di `/home/rafif/Projects/dst-routing-v3`:

```text
Baca `research/agentic-deepdive/new/X3-MASTERPLAN-dsh-v4-deepseek1017.md` dan `AGENTS.md`.
Eksekusi WP-0 sampai WP-6 secara berurutan sesuai Operating Envelope Bagian 0:
1. Delegasikan implementasi tiap WP besar ke subagent worker segar agar konteks utamamu tetap di bawah 120k token.
2. Wajib TDD merah->hijau di atas baseline 170/170 tes (`statePath: null`).
3. Jalankan Gate Review lintas-keluarga di akhir WP-2 (`oc/glm-5.3-flash-free` / `hive/zai-org/glm-5.3-flash`), WP-3 (`ag/gemini-4-argon`), dan WP-4 (`ag/claude-sonnet-5-5`).
4. Sebelum menjalankan `--apply` ke luar workspace (`~/Projects/dsh-routingV2`, `~/.dsh/`, `~/.agents/skills/`), tunjukkan hasil dry-run & suite tes hijau lalu minta konfirmasiku via `ask_user_question`.
```
