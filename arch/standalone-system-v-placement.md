# Standalone System V placement

Decision: `SystemVCallingConvention` consumes the ordered lowered signature and returns a parallel vector of locations, an optional direct-return location, and the 16-byte-aligned stack-argument area size. Integer and pointer operands use RDI, RSI, RDX, RCX, R8, R9; floats independently use XMM0–XMM7. Overflow operands share successive 8-byte incoming stack slots in signature order, indexed from zero (first incoming stack operand at RBP+16 with the standard frame). Direct integer/pointer returns use RAX and floats use XMM0. An indirect-return pointer is an ordinary lowered operand and has no direct return location.

Alternatives: a pointer-keyed map duplicates ordering, requires hashing and ties key lifetime to vector storage; indexing by a parameter's source index conflates explicit operands and their supplementary bases. Both were rejected in favor of a parallel vector indexed by lowered operand position.
