# Graph Report - agentic-deepdive  (2026-11-08)

## Corpus Check
- 31 files · ~48,500 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 67 nodes · 96 edges · 9 communities
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- C0: Fondasi Harness & Prinsip (H1, M1, M2, SINTESIS)
- C1: Mikro-kernel Cordis & Lifecycle DSH (D1-D4, D6-D8, D12)
- C2: Prompt Caching, Konteks & Compaction (D5, D9-D11, M4, P1)
- C3: Loop Engineering & Terminasi (D13, R2, S2)
- C4: Orkestrasi, Routing & Subagent (M3, R1, X2)
- C5: Graph Engineering & Memory/Dreaming (R3, V1, G1)
- C6: Masalah Terukur di Mesin Ini (P1, O1, O2, X2, V1)
- C7: Antitesis & Koreksi Diri Empiris (README, R1-R3, O1, P0)
- C8: Rencana Sistem & Urutan Eksekusi DSH (P0, X1, V1)

## God Nodes (most connected - your core abstractions)
1. `S1 Prefix stabil` - 7 edges
2. `P0 Guard anti-pengulangan` - 7 edges
3. `Definisi harness bagus` - 6 edges
4. `S2 Konteks tumbuh lambat` - 6 edges
5. `S5 Model-visible means logged` - 6 edges
6. `PromptAssembly satu pintu & suffix volatil` - 6 edges
7. `Tiga loop bawaan DSH: agent-loop, goal, ralph` - 6 edges
8. `Empat sinyal terminasi loop` - 6 edges
9. `Fase 1: Pesan error korektif & disiplin routing subagent` - 6 edges
10. `Tidak ada deteksi stagnasi` - 5 edges

## Surprising Connections (you probably didn't know these)
- `Persistensi sesi: immutable generations & attempt` --implements--> `S5 Model-visible means logged`  [EXTRACTED]
  new/D6-sesi-dan-persistensi.md → new/H1-definisi-harness-bagus.md
- `8 ADR ditolak & disiplin 'What we give up'` --requires--> `S5 Model-visible means logged`  [EXTRACTED]
  new/D8-adr-ditolak.md → new/H1-definisi-harness-bagus.md
- `Verifikasi kode DSH: 32 SECTION_ORDERS` --references--> `PromptAssembly satu pintu & suffix volatil`  [EXTRACTED]
  new/D12-verifikasi-kode.md → new/D5-konteks-dan-compaction.md
- `Default compaction 0,8/0,16 & Omitted.exact` --implements--> `S2 Konteks tumbuh lambat`  [EXTRACTED]
  new/D10-adr-arsip.md → new/H1-definisi-harness-bagus.md
- `Pangsa cache 97,6% -> hemat biaya 94,5%` --references--> `S1 Prefix stabil`  [EXTRACTED]
  new/P1-pengukuran-nyata.md → new/H1-definisi-harness-bagus.md

## Hyperedges (group relationships)
- **Rantai Stagnasi Loop -> Guard P0** — F_no_stagnasi, P_update_goal_190, P_sia_sia_691, X_koreksi_hash_arg, R_P0_repeat_guard [INFERRED]
- **Rantai Kebijakan Tak Diketahui -> Feedback On-Demand** — T_S4_kebijakan, T_S4b_pasangan_prompt, T_V1_hollman_hierarki, P_policy_blindness_261, X_koreksi_aturan_prompt, R_X1_fase1_korektif [INFERRED]
- **Rantai Ekonomi & Reliabilitas Orkestrasi** — T_M3_prediktor, T_R1_mahal_murah, F_subagent_cache_isolated, A_biaya_induk_anak, P_orkestrasi_rawan_69x, P_anak_model_mahal, X_foreman_mahal [INFERRED]
- **Rantai Stabilitas Cache & Pertumbuhan Konteks** — T_S1_prefix, T_S2_konteks, D_prompt_assembly, D_compaction_repeat, A_hemat_945, A_break_212, A_g_2376, P_cold_turn_6pct, P_skill_injeksi_2030 [INFERRED]
- **Rantai Oracle Deterministik & Anti Reward-Hacking** — T_oracle_deterministik, T_maker_checker, T_stopping_4sinyal, F_ralph_selfreport, A_mast_434, A_specbench_97_0, R_X1_fase5_ralph_uji [INFERRED]
- **Rantai Memori Lintas-Sesi & Dreaming** — T_S5_log, D_session_log, T_V1_mukta_dreaming, P_state_bocor_89x, R_X1_fase3_state_cas, R_V1_dreaming_pipeline [INFERRED]
- **Rantai Graph Engineering di DSH** — T_R3_disambiguasi, F_workflow_graf_kode, A_graphrag_tradeoff, A_hop5_44, R_sistem_graph_dsh [INFERRED]

## Communities (9 total, 0 thin omitted)

### Community 0 - "C0: Fondasi Harness & Prinsip (H1, M1, M2, SINTESIS)"
Cohesion: 0.20
Nodes (10): Definisi harness bagus, S1 Prefix stabil, S2 Konteks tumbuh lambat, S3 Kegagalan terlihat dan murah, S4 Kebijakan tidak bisa dilewati, S4b Guard wajib punya panduan korektif, S5 Model-visible means logged, Context rot & 4 kegagalan konteks (M1) (+2 more)

### Community 1 - "C1: Mikro-kernel Cordis & Lifecycle DSH (D1-D4, D6-D8, D12)"
Cohesion: 0.14
Nodes (8): Fondasi Cordis: efek reversibel & 5 dispatch, Mikro-kernel DSH: 109 service & 36 seam, Agent lifecycle: turn, step, waterfall pre-step, Pipeline tool 18 langkah & ToolGuard monotonik, Persistensi sesi: immutable generations & attempt, 20 Titik ekstensi & agent.inject(), 8 ADR ditolak & disiplin 'What we give up', Verifikasi kode DSH: 32 SECTION_ORDERS

### Community 2 - "C2: Prompt Caching, Konteks & Compaction (D5, D9-D11, M4, P1)"
Cohesion: 0.11
Nodes (8): PromptAssembly satu pintu & suffix volatil, Kelemahan compaction berulang & recallable-compaction, Default compaction 0,8/0,16 & Omitted.exact, Plan mode: PLAN_POLICY=500 & katalog tool tetap, Metode pengukuran 8 langkah (M4), Pangsa cache 97,6% -> hemat biaya 94,5%, Cache break 2,12% per step (lulus <3%), Pertumbuhan konteks median g = 2.376 token/step

### Community 3 - "C3: Loop Engineering & Terminasi (D13, R2, S2)"
Cohesion: 0.24
Nodes (10): Tiga loop bawaan DSH: agent-loop, goal, ralph, Goal activation fail-closed (disarm saat restart), Ralph mengandalkan self-report worker, Tidak ada deteksi stagnasi, Empat sinyal terminasi loop, Oracle deterministik, Maker/checker split, 43,4% kegagalan dari loop/stopping/verifikasi (+2 more)

### Community 4 - "C4: Orkestrasi, Routing & Subagent (M3, R1, X2)"
Cohesion: 0.33
Nodes (4): Prediktor delegasi F1-F4 & kontrak 6-field (M3), Prinsip R1: Mahal memutuskan, murah mengerjakan, Subagent DSH terisolasi -> cache induk aman, Biaya korpus: Induk $127,03 vs Anak $34,25

### Community 5 - "C5: Graph Engineering & Memory/Dreaming (R3, V1, G1)"
Cohesion: 0.20
Nodes (6): Disambiguasi Graph Engineering: Workflow vs Memory, DSH workflow() = graf-sebagai-kode (pipeline/parallel), GraphRAG: +10,5pp multi-hop tapi 377x token/query, Bencana multi-hop: 5-hop @ 85% runtuh ke 44,4%, Hierarki abstraksi Hollman: Tool -> Skill -> Subagent -> Hook, Mukta: Dreaming out-of-band & 4 guardrail memori

### Community 6 - "C6: Masalah Terukur di Mesin Ini (P1, O1, O2, X2, V1)"
Cohesion: 0.03
Nodes (9): update_goal 88,1% gagal (190x berulang di 1 sesi), 691 panggilan sia-sia di 68/813 sesi, 26,1% kegagalan tool (521/1.995) akibat buta aturan guard, Tool orkestrasi 6,9x lebih rawan gagal (19,2% vs 2,8%), 45% anggaran sesi anak habis di model premium, routing-guard-state.json bocor 89x (57.026 entri), Cache dingin di 10 awal-turn >50k (6,1% biaya), Katalog skill disuntikkan 2.030x di user/message & AGENTS.md 14,4KB (+1 more)

### Community 7 - "C7: Antitesis & Koreksi Diri Empiris (README, R1-R3, O1, P0)"
Cohesion: 0.00
Nodes (5): Antitesis R1: Orkestrator bodoh/mahal merusak efisiensi, Antitesis R2: Cognitive surrender & comprehension debt, Koreksi O1: 44 tool TIDAK mubazir secara global (32/33 dipakai), Koreksi P0: Guard gagal jika pakai hash argumen, Koreksi V1 atas X1: Jangan tumpuk semua aturan di prompt permanen

### Community 8 - "C8: Rencana Sistem & Urutan Eksekusi DSH (P0, X1, V1)"
Cohesion: 0.10
Nodes (7): Fase 0: Diagnostik read-only (cold-turn, output size, hasil anak), Fase 1: Pesan error korektif & disiplin routing subagent, P0 Guard anti-pengulangan, Fase 3: Dedup Map & concurrency hash pada routing-guard-state.json, Fase 4: Pipeline 'Dreaming' batch mingguan DSH, Fase 5: Mount tool-ralph & eksperimen A/B Ralph vs Goal, Fase 6: Integrasi Graphify & subgraf di user-suffix

## Knowledge Gaps
- **16 isolated node(s):** `Context rot & 4 kegagalan konteks (M1)`, `Sintesis: 11 ditiru, 6 dihindari`, `Persistensi sesi: immutable generations & attempt`, `8 ADR ditolak & disiplin 'What we give up'`, `Kelemahan compaction berulang & recallable-compaction` (+11 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 16 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Tiga loop bawaan DSH: agent-loop, goal, ralph` connect `C3: Loop Engineering & Terminasi (D13, R2, S2)` to `C1: Mikro-kernel Cordis & Lifecycle DSH (D1-D4, D6-D8, D12)`?**
  _High betweenness centrality (0.008) - this node is a cross-community bridge._
- **Why does `Agent lifecycle: turn, step, waterfall pre-step` connect `C1: Mikro-kernel Cordis & Lifecycle DSH (D1-D4, D6-D8, D12)` to `C0: Fondasi Harness & Prinsip (H1, M1, M2, SINTESIS)`?**
  _High betweenness centrality (0.006) - this node is a cross-community bridge._
- **What connects `Context rot & 4 kegagalan konteks (M1)`, `Sintesis: 11 ditiru, 6 dihindari`, `Persistensi sesi: immutable generations & attempt` to the rest of the system?**
  _16 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `C1: Mikro-kernel Cordis & Lifecycle DSH (D1-D4, D6-D8, D12)` be split into smaller, more focused modules?**
  _Cohesion score 0.14285714285714285 - nodes in this community are weakly interconnected._
- **Should `C2: Prompt Caching, Konteks & Compaction (D5, D9-D11, M4, P1)` be split into smaller, more focused modules?**
  _Cohesion score 0.10714285714285714 - nodes in this community are weakly interconnected._
- **Should `C6: Masalah Terukur di Mesin Ini (P1, O1, O2, X2, V1)` be split into smaller, more focused modules?**
  _Cohesion score 0.027777777777777776 - nodes in this community are weakly interconnected._
- **Should `C7: Antitesis & Koreksi Diri Empiris (README, R1-R3, O1, P0)` be split into smaller, more focused modules?**
  _Cohesion score 0.0 - nodes in this community are weakly interconnected._