"""
tools/keyboard_input.py — Gõ văn bản từng ký tự như người thật đang thao tác bàn phím (Win32 SendInput).

    python tools/keyboard_input.py --stdin [--delay-ms 32] [--jitter-ms 14]
    python tools/keyboard_input.py --text "Xin chào Iris" [--delay-ms 32]

Dùng KEYEVENTF_UNICODE (SendInput) để gõ được cả tiếng Việt có dấu từng ký tự một
mà không bị Unikey/EVKey hoặc bố cục bàn phím làm sai dấu, đồng thời không đụng vào Clipboard.
"""
import argparse
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _common  # noqa: E402

INPUT_KEYBOARD = 1
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
VK_RETURN = 0x0D
VK_TAB = 0x09


def _send_vk(user32, INPUT, KEYBDINPUT, vk):
    import ctypes

    arr = (INPUT * 2)()
    arr[0].type = INPUT_KEYBOARD
    arr[0].ki = KEYBDINPUT(wVk=vk, wScan=0, dwFlags=0, time=0, dwExtraInfo=0)
    arr[1].type = INPUT_KEYBOARD
    arr[1].ki = KEYBDINPUT(wVk=vk, wScan=0, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=0)
    user32.SendInput(2, arr, ctypes.sizeof(INPUT))


def _send_unicode_unit(user32, INPUT, KEYBDINPUT, code_unit):
    import ctypes

    arr = (INPUT * 2)()
    arr[0].type = INPUT_KEYBOARD
    arr[0].ki = KEYBDINPUT(wVk=0, wScan=code_unit, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=0)
    arr[1].type = INPUT_KEYBOARD
    arr[1].ki = KEYBDINPUT(
        wVk=0,
        wScan=code_unit,
        dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
        time=0,
        dwExtraInfo=0,
    )
    user32.SendInput(2, arr, ctypes.sizeof(INPUT))


def type_human_text(text, delay_ms=32, jitter_ms=14):
    """Gõ từng ký tự Unicode bằng Win32 SendInput với nhịp độ giống người thật."""
    import ctypes
    from ctypes import wintypes

    if not text:
        return {"typed_chars": 0}

    ULONG_PTR = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [
            ("dx", wintypes.LONG),
            ("dy", wintypes.LONG),
            ("mouseData", wintypes.DWORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class HARDWAREINPUT(ctypes.Structure):
        _fields_ = [
            ("uMsg", wintypes.DWORD),
            ("wParamL", wintypes.WORD),
            ("wParamH", wintypes.WORD),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [
            ("mi", MOUSEINPUT),
            ("ki", KEYBDINPUT),
            ("hi", HARDWAREINPUT),
        ]

    class INPUT(ctypes.Structure):
        _anonymous_ = ("_u",)
        _fields_ = [
            ("type", wintypes.DWORD),
            ("_u", _INPUT_UNION),
        ]

    user32 = ctypes.windll.user32
    base_delay = max(0.0, min(float(delay_ms), 250.0)) / 1000.0
    jitter = max(0.0, min(float(jitter_ms), 100.0)) / 1000.0

    # Chuẩn hoá CRLF -> LF để không nhấn Enter 2 lần
    normalized = str(text).replace("\r\n", "\n").replace("\r", "\n")
    typed_count = 0

    for ch in normalized:
        if ch == "\n":
            _send_vk(user32, INPUT, KEYBDINPUT, VK_RETURN)
        elif ch == "\t":
            _send_vk(user32, INPUT, KEYBDINPUT, VK_TAB)
        else:
            # Chuyển sang UTF-16LE để hỗ trợ cả ký tự ngoài BMP (emoji/surrogate pair)
            utf16 = ch.encode("utf-16-le")
            for i in range(0, len(utf16), 2):
                unit = int.from_bytes(utf16[i:i + 2], "little")
                _send_unicode_unit(user32, INPUT, KEYBDINPUT, unit)
        typed_count += 1
        if base_delay > 0 or jitter > 0:
            pause = max(0.005, base_delay + (random.uniform(-jitter, jitter) if jitter > 0 else 0.0))
            if ch in (" ", ".", ",", "!", "?", "\n"):
                pause *= 1.35
            time.sleep(pause)

    return {"typed_chars": typed_count}


def build_parser():
    p = argparse.ArgumentParser(description="Gõ văn bản từng ký tự bằng bàn phím ảo Win32 SendInput.")
    p.add_argument("--text", default=None, help="Chuỗi cần gõ")
    p.add_argument("--stdin", action="store_true", help="Đọc nội dung cần gõ từ stdin")
    p.add_argument("--delay-ms", type=float, default=32.0, help="Độ trễ trung bình mỗi ký tự (ms)")
    p.add_argument("--jitter-ms", type=float, default=14.0, help="Dao động tự nhiên (ms)")
    return p


def main(argv=None):
    args = build_parser().parse_args(argv)
    if args.stdin:
        text = sys.stdin.read()
    elif args.text is not None:
        text = args.text
    else:
        _common.fail("Thiếu --text hoặc --stdin.")
        return

    res = type_human_text(text, delay_ms=args.delay_ms, jitter_ms=args.jitter_ms)
    _common.emit(True, message=f"Đã gõ {res['typed_chars']} ký tự bằng bàn phím.", **res)


if __name__ == "__main__":
    _common.ensure_utf8()
    _common.dpi_aware()
    main()
