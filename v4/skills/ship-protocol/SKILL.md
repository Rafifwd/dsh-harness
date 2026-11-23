---
name: ship-protocol
description: Protokol pengiriman kerja coding — klasifikasi tugas, /grill-me + ACTIVE-SPEC, kontrak delegasi, gate deterministik dan review lintas-keluarga. Pakai saat memulai/menutup pekerjaan multi-langkah, bugfix, slice backend, atau fitur UI. Menggantikan quality-orchestration.
user-invocable: true
disable-model-invocation: false
---
# Ship Protocol

Alur: klasifikasi → spec → delegasi → gate → cleanup. Design law milik `ui-craft`.

## 1. Enam kelas tugas

| Kelas | Skills | Reviewer / Eskalasi | Spec? |
|---|---|---|---|
| Trivial (<30 baris, 1 file, 0 logika baru) | — | self-check | tidak |
| Bugfix | `diagnosing-bugs`; `tdd` | GLM (§3); gagal 2× → `zd/claude-sonnet-5-5` | tidak — hipotesis + merah→hijau |
| Slice-Backend | `codebase-design`, `tdd`, `domain-modeling` | GLM logic/DB; arsitek `zd/claude-sonnet-5-5`, director `cx/gpt-5.6-luna[1m]` (non-author) | wajib, S1..Sn |
| Product-UI | `ui-craft` WAJIB; `better-ui` hanya data | `zd/claude-sonnet-4-6` @ `nine-router`, 1 pass | wajib + visual/aset |
| Riset/Audit | `data-analytics` bila ada data | GLM; **tanpa izin perbaikan** | ringkas: tanya + bukti |
| Security/ireversibel | `security-audit` | `zd/claude-sonnet-5-5`, otoritas akhir, **1×** | wajib: rollback |

**Izin audit ≠ izin perbaikan.** Audit/riset berhenti di temuan + rekomendasi; perbaikan menunggu persetujuan manusia.

**[Batas data] Dilarang kirim ke subagent:** rahasia, kredensial, PII, dump produksi, atau logika auth/pembayaran mentah. Untuk Security review, kirim ringkasan/path tersanitasi saja.

Reviewer ≠ keluarga penulis & induk (`deepseek` / `codex` / `gemini` ≠ `glm` ≠ `claude`).

## 2. `/grill-me` + readiness

1. **Scan dulu, tanya kemudian.** Baca `HANDOFF.md`, `AGENTS.md`, `git status`, entry point, tes. Tanya hal yang sudah ada di repo = gagal.
2. **Satu ronde** `ask_user_question`: maks 5 pertanyaan beropsi default; sisanya jadi asumsi spec.
3. `docs/spec/ACTIVE-SPEC.md` **< 150 baris**: Objective · Honest-claims boundary · visual/aset (jika UI) · Slices S1..Sn (vertikal) · oracle deterministik persis.
4. **Tanpa `git`**: langkah pertama = `git init` + `.gitignore` (`node_modules/`, `dist/`, `.env`, `.env.*`). `design-system/` WAJIB di-commit (`ui-craft` boleh timpa via `--force`).

## 3. Kontrak delegasi (Post-AG & G0/G2)

Enam field per `subagent`/`subagent_fork`: **(1) Goal** terverifikasi · **(2) Bans** · **(3) Input files** path eksplisit · **(4) Output format** · **(5) Evidence** command + exit code · **(6) Stop bound**.

- Wajib kirim `provider: "nine-router"` + `model` dari roster aktif. Bridge lokal `ocp/*` bukan default.
- **Peran aktif:** Worker `hive/deepseek-ai/deepseek-v4.1-flash-1017` (backup `oc/deepseek-v4.1-flash-free`); Architect `zd/claude-sonnet-5-5`; Director `cx/gpt-5.6-luna[1m]`; Reader `cx/gpt-5.6-luna`; Multimodal `zd/gemini-4-argon`; Visual `oc/mimo-v2.6-flash-free`; SVG `zd/gemini-3.8-flash`; Product Gate `oc/nemotron-3.5-lightning-free`.
- **Aturan ketat G0/G2:** Reviewer wajib beda keluarga dengan induk & penulis (`hive/zai-org/glm-5.3-flash`, `oc/glm-5.3-flash-free`, atau `zd/claude-sonnet-5-5`). Saat `writesSince > 0`, awali `description` worker dengan kata kerja produksi (`Draft`, `Author`, `Implement`, `Build`, `Write`, `Generate`).
- `reasoning_effort` **hanya** `low|medium|high` di `hive/deepseek-ai/deepseek-v4.1-flash-1017` (hindari `max`); omit di `cx/*`/`zd/*`/`oc/*`.
- Konteks anak **< 120k token**: baca massal → `cx/gpt-5.6-luna` / `oc/mimo-v2.6-flash-free`, handoff ≤1.500 token.
- Paket worker `deepseek-v4.1-flash-1017`: wajib *type annotations*/JSDoc, **min. 1 tes negatif + 1 tes batas/konkurensi**, serta TTL/timeout/cap konkret — **induk cek di Tahap 1**.
- Baca konteks 50k–150k token atau memo teknis → `hive/zai-org/glm-5.3-flash`.
- **Maks 2 anak aktif**; kumpulkan anak yang berjalan, jangan dispatch ulang.

## 4. Dua tahap gate

**Tahap 1 — oracle deterministik.** Paste exit code `0`: typecheck · lint · unit · integration · e2e · prod build · browser nyata. HTTP 200 bukan bukti UI.

**Tahap 2 — review lintas-keluarga.** Bekukan artefak dulu. Logic/DB/API → GLM (`hive/zai-org/glm-5.3-flash` / `oc/glm-5.3-flash-free`) atau `zd/claude-sonnet-5-5`. UI/copy/produk → `zd/claude-sonnet-4-6` @ `nine-router`, 1 pass.

**Adjudikasi induk + anti-meta.** Verifikasi ulang klaim angka/baris reviewer dengan skrip (`node`/`grep`/`wc`). Prosa Indonesia GLM wajib bersih dari ekor meta ("Jumlah kata: ...") & placeholder mentah (`[Nama]`).

Reviewer ≠ keluarga penulis; keluarga tak dikenal = tolak. Maks 1 revisi terarah lalu gate ulang. Nit tidak memblokir. Tanpa reviewer sah → **PARTIAL**. Ledger: implementasi, verifikasi perilaku, review independen + bukti.

## 5. Cleanup

Sebelum tutup turn: `job_kill` job sementara, matikan dev/preview server, pastikan 0 port terbuka, hapus artefak sementara.
