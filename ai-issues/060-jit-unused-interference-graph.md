# [REFACTOR] Use the interference graph in the planned register allocator

Priority: P2

`CompileFunction::CompileToAddressImpl` constructs a liveness-based interference graph for each function. The current `TrivialStackRegalloc::Allocate` checks only its node count and ignores the edges, so the graph has no effect on current allocation and adds compilation work and memory use. The intended direction is to retain this graph as input to a better register allocator and make that allocator consume it; do not remove liveness analysis, which remains necessary for safepoint roots.
