# JIT liveness

`LivenessAnalysis` computes block-level liveness once and returns a `Liveness` result containing packed live-value bitmaps for each CHIR expression and each block exit. A lookup maps each expression to its bitmap row: the row is liveness before the expression, and the next row in the same block is liveness after it. Block entry liveness is the first row, including the exit row for an empty block. This shares instruction-level liveness among interference construction, safepoint metadata generation, and debug output without repeated backward walks.

Bitmaps include both normal and exceptional successors. Safepoints still perform separate must-initialization, reference-provenance and GC-root classification; ordinary liveness alone cannot identify safe roots. CHIR blocks and expressions must remain alive and unchanged from analysis until the result is discarded after function compilation. A compact row per expression plus block exit uses more temporary memory than recomputing rows on demand, in exchange for reducing repeated work during JIT compilation.

The JIT no longer computes per-object local-finalizer frontiers or emits early registry removals. Local finalizable objects remain registered until local-region lifecycle handling; see `jit-local-finalizer-deferral.md`.

Refactor verification: `./build.sh` exited 0. Numbered JIT examples 01–10 were run independently; each exited 0. These examples do not exercise local-region finalizer frontiers, so finalizer-specific generated-code behavior remains unverified.


JIT `DEBUGEXPR` emits no code and does not read or define a runtime value. Both shared liveness transfer paths therefore ignore it while retaining its bitmap row. This keeps debug-only uses from postponing finalization or extending register-allocation and GC liveness.

The JIT retains the liveness-based interference graph as the intended input to a future register allocator. The current `TrivialStackRegalloc` checks only its node count and ignores the graph's edges, so construction adds compilation work without affecting current allocation. Preserve this groundwork for the planned allocator; do not treat the graph as a currently active register-allocation optimization.

Verification: `./build.sh` exited 0. With `build/build/lib` on `LD_LIBRARY_PATH`, `timeout 30s build/build/bin/cjc --jit examples/NN_*.cj` exited 0 and returned 0 for each numbered example (01–10). A temporary CHIR harness confirmed that a debug-only successor does not keep the object live and that the frontier selects the dead edge and the real last use. A temporary generated-code test used a native support package (`cjc --experimental --enable-local-mode --output-type=dylib`) and `cjc --jit --experimental --enable-local-mode --import-path .`: both commands exited 0, and JIT main returned 0 after checking that finalization happened exactly once on both paths and not before the real use.
