# JIT function metadata: byte layout

This is the x86-64 runtime format. For what the runtime uses it for, start with the [quick guide](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-docs/jit-metadata-builder-methods.md).

## Prefix and descriptor

Memory order in a published JIT allocation: **four-byte prefix → function entry and machine code → alignment padding, if needed → descriptor**.

- **Prefix:** signed 32-bit little-endian `descriptorAddress - (entryAddress - 4)`. The descriptor is four-byte aligned, and the displacement must fit and be nonzero.
- **Descriptor:** seven 32-bit little-endian words, then trace strings and their dictionary, the stack map, and an optional exception table.
- **Header words, in order:** stack-map offset, machine-code size, function name offset, source directory offset, source filename offset, dictionary offset, exception-table offset. Offsets are measured from the descriptor start **except** the exception-table offset: that one is measured from its own header word. Zero in that word means no exception table.

## Stack map

The stack map starts with frame size and saved-register information. Each safepoint row has a 32-bit PC offset from the function entry and compact indices into tables for register masks, frame slots, source lines, and derived pointers. PCs are sorted and unique; the runtime matches them exactly. Indices start at one; zero means no entry. Slot bitmaps start at the highest recorded `rbp` offset and step down in eight-byte increments.

A derived pointer points inside an object and is recorded with its GC base. Entries follow the order of GC general-purpose registers by increasing mask bit, then GC slots by descending offset. Separate **stack roots** point into the stack itself so they can be fixed up if it moves. Their columns appear only in stack-growth mode. `stackGrowth` must match the runtime's mode; it does not enable growth.

Fields are packed least-significant bit first. PC rows start on byte boundaries, and five trailing zero bytes allow the runtime bit reader to read past the final field.

## Exception table

Sorted call-site ranges map to **landing pads** (handler or cleanup code). Each entry stores the range start, length, landing-pad offset, and action as unsigned base-128 integers (ULEB128). Action zero means cleanup only. Catch actions reference up to 255 encoded type entries, stored as pointers in reverse order; a null type pointer means catch-all.

**Sources:** `src/JIT/X86_64/RuntimeMetadata/FunctionMetadata.cpp` (`EncodePrefix`, `EncodeDescriptor`, `EncodeStackMap`, `EncodeExceptionTable`); `cangjie_runtime/runtime/src/StackMap/` (reader).
