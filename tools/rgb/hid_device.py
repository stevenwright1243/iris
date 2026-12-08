"""Talk to a USB HID device (keyboard, mouse receiver) with nothing but Windows itself.

Only what inputs.py needs: find a device's control interface, send it a message and read
messages back with a time limit. Sharing is allowed, so other programs can keep it open.
"""

import ctypes
import ctypes.wintypes as wt

_setup, _hid = ctypes.windll.setupapi, ctypes.windll.hid
_k = ctypes.WinDLL("kernel32", use_last_error=True)
_INVALID = ctypes.c_void_p(-1).value


class _GUID(ctypes.Structure):
    _fields_ = [("a", wt.DWORD), ("b", wt.WORD), ("c", wt.WORD), ("d", ctypes.c_ubyte * 8)]


class _INTERFACE(ctypes.Structure):
    _fields_ = [("cb", wt.DWORD), ("guid", _GUID), ("flags", wt.DWORD), ("reserved", ctypes.c_void_p)]


class _CAPS(ctypes.Structure):
    _fields_ = [("usage", wt.USHORT), ("usage_page", wt.USHORT), ("input_size", wt.USHORT),
                ("output_size", wt.USHORT), ("feature_size", wt.USHORT), ("rest", wt.USHORT * 27)]


class _OVERLAPPED(ctypes.Structure):
    _fields_ = [("internal", ctypes.c_void_p), ("internal_high", ctypes.c_void_p),
                ("offset", wt.DWORD), ("offset_high", wt.DWORD), ("event", wt.HANDLE)]


_setup.SetupDiGetClassDevsW.restype = ctypes.c_void_p
_setup.SetupDiEnumDeviceInterfaces.argtypes = [
    ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wt.DWORD, ctypes.c_void_p]
_setup.SetupDiGetDeviceInterfaceDetailW.argtypes = [
    ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wt.DWORD, ctypes.c_void_p, ctypes.c_void_p]
_setup.SetupDiDestroyDeviceInfoList.argtypes = [ctypes.c_void_p]
_hid.HidD_GetPreparsedData.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
_hid.HidP_GetCaps.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
_hid.HidD_FreePreparsedData.argtypes = [ctypes.c_void_p]
_k.CreateFileW.restype = ctypes.c_void_p
_k.CreateFileW.argtypes = [wt.LPCWSTR, wt.DWORD, wt.DWORD, ctypes.c_void_p, wt.DWORD, wt.DWORD, ctypes.c_void_p]
_k.CloseHandle.argtypes = [ctypes.c_void_p]
_k.CreateEventW.restype = ctypes.c_void_p
_k.CreateEventW.argtypes = [ctypes.c_void_p, wt.BOOL, wt.BOOL, wt.LPCWSTR]
_k.WaitForSingleObject.argtypes = [ctypes.c_void_p, wt.DWORD]
for _f in (_k.ReadFile, _k.WriteFile):
    _f.argtypes = [ctypes.c_void_p, ctypes.c_void_p, wt.DWORD, ctypes.c_void_p, ctypes.c_void_p]
_k.GetOverlappedResult.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wt.BOOL]
_k.CancelIoEx.argtypes = [ctypes.c_void_p, ctypes.c_void_p]


class HidError(RuntimeError):
    pass


def _paths():
    guid = _GUID()
    _hid.HidD_GetHidGuid(ctypes.byref(guid))
    devices = _setup.SetupDiGetClassDevsW(ctypes.byref(guid), None, None, 0x12)  # present, interfaces
    try:
        index = 0
        while True:
            item = _INTERFACE()
            item.cb = ctypes.sizeof(item)
            if not _setup.SetupDiEnumDeviceInterfaces(devices, None, ctypes.byref(guid), index, ctypes.byref(item)):
                return
            index += 1
            need = wt.DWORD()
            _setup.SetupDiGetDeviceInterfaceDetailW(devices, ctypes.byref(item), None, 0, ctypes.byref(need), None)
            detail = ctypes.create_string_buffer(need.value)
            ctypes.cast(detail, ctypes.POINTER(wt.DWORD))[0] = 8
            if _setup.SetupDiGetDeviceInterfaceDetailW(devices, ctypes.byref(item), detail, need, None, None):
                yield ctypes.wstring_at(ctypes.addressof(detail) + 4)
    finally:
        _setup.SetupDiDestroyDeviceInfoList(devices)


def _caps(path: str) -> _CAPS | None:
    handle = _k.CreateFileW(path, 0, 3, None, 3, 0, None)
    if handle in (None, _INVALID):
        return None
    try:
        data = ctypes.c_void_p()
        if not _hid.HidD_GetPreparsedData(handle, ctypes.byref(data)):
            return None
        caps = _CAPS()
        _hid.HidP_GetCaps(data, ctypes.byref(caps))
        _hid.HidD_FreePreparsedData(data)
        return caps
    finally:
        _k.CloseHandle(handle)


class HidDevice:
    """The interface of USB device vendor:product with this usage page and usage."""

    def __init__(self, vendor: int, product: int, usage_page: int, usage: int):
        ids = f"vid_{vendor:04x}&pid_{product:04x}"
        for path in _paths():
            if ids not in path.lower():
                continue
            caps = _caps(path)
            if caps and (caps.usage_page, caps.usage) == (usage_page, usage):
                break
        else:
            raise HidError(f"no device {vendor:04x}:{product:04x} is connected")
        self.input_size, self.output_size = caps.input_size, caps.output_size
        self.handle = _k.CreateFileW(path, 0xC0000000, 3, None, 3, 0x40000000, None)
        if self.handle in (None, _INVALID):
            raise HidError(f"{vendor:04x}:{product:04x} can't be opened (error {ctypes.get_last_error()})")

    def __enter__(self):
        return self

    def __exit__(self, *_):
        _k.CloseHandle(self.handle)

    def _transfer(self, function, buffer, size: int, timeout_ms: int) -> int | None:
        event = _k.CreateEventW(None, True, False, None)
        try:
            job = _OVERLAPPED()
            job.event = event
            done = wt.DWORD()
            if not function(self.handle, buffer, size, None, ctypes.byref(job)):
                if ctypes.get_last_error() != 997:  # still going
                    raise HidError(f"HID transfer failed (error {ctypes.get_last_error()})")
                if _k.WaitForSingleObject(event, timeout_ms) != 0:
                    _k.CancelIoEx(self.handle, ctypes.byref(job))
                    _k.GetOverlappedResult(self.handle, ctypes.byref(job), ctypes.byref(done), True)
                    return None
            if not _k.GetOverlappedResult(self.handle, ctypes.byref(job), ctypes.byref(done), True):
                raise HidError(f"HID transfer failed (error {ctypes.get_last_error()})")
            return done.value
        finally:
            _k.CloseHandle(event)

    def write(self, message: bytes) -> None:
        """Send a message (its first byte is the report number), padded to the device's size."""
        buffer = ctypes.create_string_buffer(message.ljust(self.output_size, b"\0"), self.output_size)
        if self._transfer(_k.WriteFile, buffer, self.output_size, 1000) is None:
            raise HidError("the device didn't take the message")

    def read(self, timeout_ms: int) -> bytes | None:
        """The next message from the device, or None if there isn't one in time."""
        buffer = ctypes.create_string_buffer(self.input_size)
        count = self._transfer(_k.ReadFile, buffer, self.input_size, timeout_ms)
        return None if count is None else buffer.raw[:count]
