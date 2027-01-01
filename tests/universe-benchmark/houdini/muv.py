"""MUV1 reader and writer, byte-compatible with ../contract.ts."""

import json
import math
import struct

import numpy as np

MAGIC = b"MUV1"
DTYPES = {
    "u8": np.dtype("u1"),
    "u16": np.dtype("<u2"),
    "u32": np.dtype("<u4"),
    "f32": np.dtype("<f4"),
}
MAX_HEADER = 1 << 20


class MuvError(ValueError):
    pass


def _number(value):
    # JSON.stringify formats floats differently from repr(); match it.
    if not math.isfinite(value):
        raise MuvError("meta numbers must be finite")
    if value == 0:
        return "0"
    if 1e-6 <= abs(value) < 1e21:
        return np.format_float_positional(value, unique=True, trim="-")
    mantissa, exponent = repr(value).split("e")
    return f"{mantissa.removesuffix('.0')}e{int(exponent):+d}"


def _json(value):
    if value is None or isinstance(value, (bool, int, str)):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, float):
        return _number(float(value))
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(_json(v) for v in value) + "]"
    if isinstance(value, dict):
        # JavaScript reorders integer-like keys, which would break byte equality.
        if any(not isinstance(k, str) or k.isdigit() for k in value):
            raise MuvError("meta keys must be non-numeric strings")
        return "{" + ",".join(f"{_json(k)}:{_json(v)}" for k, v in value.items()) + "}"
    raise MuvError(f"unsupported meta value: {type(value).__name__}")


def _padded(size):
    return (size + 3) // 4 * 4


def encode(meta, arrays):
    sections, chunks, offset = [], [], 0
    for name, array in arrays.items():
        array = np.asarray(array)
        kind = next(
            (k for k, d in DTYPES.items() if (array.dtype.kind, array.dtype.itemsize) == (d.kind, d.itemsize)),
            None,
        )
        if kind is None or array.ndim != 1:
            raise MuvError(f"section {name!r} must be a flat u8/u16/u32/f32 array")
        raw = array.astype(DTYPES[kind], copy=False).tobytes()
        sections.append({"name": name, "type": kind, "offset": offset, "length": int(array.size)})
        chunks.append(raw + b"\0" * (_padded(len(raw)) - len(raw)))
        offset += _padded(len(raw))
    head = _json({"meta": meta, "sections": sections}).encode("utf-8")
    head += b" " * (_padded(len(head)) - len(head))
    return MAGIC + struct.pack("<I", len(head)) + head + b"".join(chunks)


def _count(value):
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


def decode(data):
    data = bytes(data)
    if len(data) < 8 or data[:4] != MAGIC:
        raise MuvError("not a MUV1 file")
    size = struct.unpack_from("<I", data, 4)[0]
    start = 8 + size
    if size > MAX_HEADER or start > len(data):
        raise MuvError("header length out of bounds")
    if start % 4:
        raise MuvError("payload is not 4-byte aligned")
    try:
        header = json.loads(data[8:start].decode("utf-8"))
        meta, sections = header["meta"], header["sections"]
    except (UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError, RecursionError) as error:
        raise MuvError(f"bad header: {error}") from None
    if not isinstance(meta, dict) or not isinstance(sections, list):
        raise MuvError("bad header: meta must be an object and sections a list")

    arrays, expected = {}, 0
    for section in sections:
        try:
            name, kind, offset, length = (section[k] for k in ("name", "type", "offset", "length"))
        except (KeyError, TypeError):
            raise MuvError("incomplete section") from None
        if not isinstance(name, str) or name in arrays:
            raise MuvError("section names must be unique strings")
        if not isinstance(kind, str) or kind not in DTYPES:
            raise MuvError(f"unknown section type: {kind!r}")
        if not _count(offset) or not _count(length):
            raise MuvError("offset and length must be non-negative integers")
        if offset % 4:
            raise MuvError("section offset is not 4-byte aligned")
        if offset != expected:
            raise MuvError("sections overlap or leave a gap")
        nbytes = length * DTYPES[kind].itemsize
        expected = offset + _padded(nbytes)
        if start + expected > len(data):
            raise MuvError("section out of bounds")
        arrays[name] = np.frombuffer(data, DTYPES[kind], length, start + offset)
    if start + expected != len(data):
        raise MuvError("payload length does not match the sections")
    return meta, arrays


def read(path):
    with open(path, "rb") as handle:
        return decode(handle.read())


def write(path, meta, arrays):
    data = encode(meta, arrays)
    temporary = f"{path}.tmp"
    with open(temporary, "wb") as handle:
        handle.write(data)
    # Readers must never see a half-written placement.
    import os

    os.replace(temporary, path)
    return len(data)
