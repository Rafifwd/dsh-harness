# Audit & Remediasi Routing DeepSeek Hive (`9router` -> `DSH`)

**Tanggal:** 23 November 2026  
**Workspace terkait:** `/home/rafif/Projects/dst-4`, `/home/rafif/Projects/dsh-routingV2`, `/home/rafif/Projects/agy-quota-panel`, `~/.dsh/`, `~/.dsh-tui/`, `~/.9router/`  
**Backup pra-perubahan:** `/home/rafif/.dsh/backups/audit-20261123/` (`10` berkas cadangan)

---

## 1. Akar Masalah `turn error · request deadline exceeded`

1. **Abort in-band pada SSE upstream Hive (`api.deploy.com`):**
   - Konfigurasi timeout di `~/.config/systemd/user/9router-local.service` memakai `FETCH_CONNECT_TIMEOUT_MS=240000` (240 detik) dan `STREAM_FIRST_CHUNK_TIMEOUT_MS=300000` (300 detik).
   - Kegagalan terjadi lebih cepat di kisaran ~184–210 detik (`10` kejadian di `~/.dsh/sessions` pada rentang `2026-11-18` s.d. `2026-11-21`, seluruhnya pada `hive/deepseek-ai/deepseek-v4.1-flash-1017`), saat upstream mengirim frame SSE `data: {"error": ...}` in-band di atas stream HTTP `200`, yang diteruskan SDK `openai/core/streaming.mjs` sebagai `APIError` dengan `status=undefined`.
   - Kondisi ini dipicu oleh setelan effort `max` pada model Hive DeepSeek (`effort: max` di `cordis.patch.yml` dan `~/.dsh-tui/effort.json`).
2. **Error `deadline exceeded` tidak dianggap retryable oleh `dsh-llm-pi-ai`:**
   - `classifyPiAiError(message)` sebelumnya hanya mencocokkan `/\btime(?:d)?\s*out\b|timeout/i`, sehingga pesan `"request deadline exceeded"` jatuh ke `"PI_AI_ERROR"` dan dilewati oleh `dsh-llm-retry`.

---

## 2. Daftar Perbaikan yang Dieksekusi

### A. Mitigasi & Retry `dsh-llm-pi-ai` + Konfigurasi Effort
- **`/home/rafif/.local/lib/npm/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js` (`L1387`):** menambahkan `\bdeadline\s+exceeded\b` pada klasifikasi `"TIMEOUT"` di `classifyPiAiError(message)`.
- **`/home/rafif/.dsh/profiles/dsh-tui/cordis.patch.yml`:**
  - Mengubah mapping `reasoningEfforts` untuk `hive/deepseek-ai/deepseek-v4.1-flash-1017` (`xhigh: high`, `max: high`) dan `dsh-tui.config.effort: high`.
  - Mengganti model `advisor` dari `ag/claude-sonnet-5-5` yang sudah dihapus ke `hive/zai-org/glm-5.3-flash`.
  - Menghapus dua baris lanjutan OAuth yang nyasar di blok env MCP `google_workspace`.
- **`/home/rafif/.dsh-tui/effort.json`:** mengubah `{"effort": "max"}` menjadi `{"effort": "high"}`.

### B. Kredensial `.env` & Integritas Profil `dsh-tui`
- **`/home/rafif/.dsh/.env`:** menyambung kembali nilai `GOOGLE_WORKSPACE_CLIENT_ID` (`71` karakter) dan `GOOGLE_WORKSPACE_REFRESH_TOKEN` (`103` karakter) menjadi satu baris bersih tanpa trailing `\` maupun tanda kutip nyasar, dengan permission `0600`.
- **`/home/rafif/.dsh/profiles/dsh-tui/compatibility.json`:** memperbarui kunci kompatibilitas ke `dsh-mcp-panel@0.6.19`.
- **`/home/rafif/.dsh/profiles/dsh-tui/package.json`:** menambahkan dependensi `"dsh-routingV2": "link:/home/rafif/Projects/dsh-routingV2"` sesuai symlink di `node_modules/`.

### C. Plugin `agy-quota-panel` & `dsh-routingV2`
- **`/home/rafif/Projects/agy-quota-panel/lib/panel.js` & `test/panel.test.mjs`:** menambahkan prop opsional `now` di `AgyQuotaPanel` dan menyuntikkan waktu uji deterministik agar test hitung mundur kuota stabil.
- **`/home/rafif/Projects/dsh-routingV2/persistence.mjs`:**
  - Memperbaiki `rootOf` pada `_merge()` untuk memecah pada `[|#]` (menangani kunci reservasi `root|seq`).
  - Menambahkan `dedupeReservations()` dan memperhitungkan `data.reservations` + `data.roots` pada kepemilikan merge, serta membuang field transien `roots` sebelum serialisasi ke disk di `StateStore.flush()`.
- **`/home/rafif/Projects/dsh-routingV2/controller.mjs`:** melacak `ownedRoots` agar slot/reservasi yang sudah dilepas tidak muncul kembali saat merge, serta menangani settlement `kind === 'foreground'` di `settleLaunch` (melepas slot, mencatat `child-outcome`, dan menutup siklus review bila `child.isReview` berhasil).
- **`/home/rafif/Projects/dsh-routingV2/index.js`:**
  - Memindahkan validasi `typeof ctx?.on !== 'function'` ke awal `apply()` sebelum registrasi `protocolRouter` / `ctx.on`.
  - Memakai profil `'default'` dan mengisolasi `LedgerStore` selama `NODE_TEST_CONTEXT` / `config.ledgerFile === null`.
  - Menyelaraskan deskripsi `PROFILES.default`, teks bantuan `/routing`, dan komentar port bridge `:8879`/`:8880`.
- **`/home/rafif/Projects/dsh-routingV2/index.js.broken-1793847740`:** dihapus.
- **Test & state `dsh-routingV2`:** menyelaraskan `routing-state.json`, `test/test-apply.mjs`, `test/test-guards.mjs`, dan `test/test-routing.mjs` terhadap arsitektur profil tunggal `default` + `ROSTER` aktif (`cx/*`, `zd/*`, `oc/*`, `hive/*`) serta aturan fail-closed `review-gate.mjs`.

### D. Pembersihan State, Ledger, SQLite `9router`, Systemd, & `AGENTS.md`
- **`/home/rafif/.dsh/routing-guard-state.json`:** dipangkas menggunakan `pruneSnapshot` — `reservations` turun dari `2230` ke `0`, mempertahankan `writes` (`207`) dan `reviews` (`44`).
- **`/home/rafif/.dsh/routing-guard-ledger.jsonl`:** menghapus `4` baris uji sintetis (`pid` `105020` dan `105386`, `root-host`/`unknown-9`), menyisakan `4836` baris.
- **`/home/rafif/.9router/db/data.sqlite`:**
  - Memperbaiki `defaultModel` koneksi `keykey` (`id: b1f386fb-303c-4cf1-87e4-ff34993e3fd7`) dari `"deepseek-v4.1-flash 1017"` menjadi `"deepseek-ai/deepseek-v4.1-flash-1017"`.
  - Menonaktifkan (`isActive = 0`) seluruh `8` akun `codebuddy-intl` yang berstatus `unavailable` (`429`/`403`); koneksi `zed` tetap `isActive = 1`.
  - Menjalankan `PRAGMA wal_checkpoint(TRUNCATE);`.
- **Systemd User Units:** menonaktifkan & menghentikan `9router-nonpro.service` (`:20129`) dan `opencode-bridge.service` (`:8880`), serta me-restart `9router-local.service` (`:20128`). Mempertahankan `9router-local.service` dan `opencode-agent-bridge.service`.
- **`/home/rafif/.dsh/AGENTS.md`:** membersihkan referensi lama `:20129`, `nine-router-nonpro`, `ag/*`, serta rute `oc/*` mati; menyelaraskan daftar model dengan allowlist di `cordis.patch.yml` dan batasan effort Hive `low|medium|high`.

---

## 3. Verifikasi Pasca-Edit Akhir

- `systemctl --user is-active 9router-local.service opencode-agent-bridge.service` -> `active`, `active`.
- `systemctl --user is-enabled 9router-nonpro.service opencode-bridge.service` -> `disabled`, `disabled`.
- `curl -sf http://127.0.0.1:20128/api/health` -> `{"ok":true}`; `/v1/models` -> `62` model (memuat `hive/deepseek-ai/deepseek-v4.1-flash-1017` dan `hive/zai-org/glm-5.3-flash`).
- `dsh --profile dsh-tui --dump-config` -> exit code `0`, memuat `effort: high`, `xhigh: high`, `max: high`, dan env OAuth Google Workspace lengkap.
- `node --test /home/rafif/Projects/agy-quota-panel/test/*.test.mjs` -> `41` pass, `0` fail.
- `node --test /home/rafif/Projects/dsh-routingV2/test/*.mjs` -> `79` pass, `0` fail.
- `python3 /home/rafif/Projects/dsh-routingV2/test/test-svg-asset.py` -> `16` pass (`OK`).
