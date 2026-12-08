"""Read-only talk with KANALI's own ADB server (127.0.0.1:5037), over its socket.

adb.exe is never run: a different version of it would stop KANALI's server and start its own.
"""
import socket


class AdbError(RuntimeError):
    pass


def _connect(*services: str, timeout: float = 5) -> socket.socket:
    s = socket.create_connection(("127.0.0.1", 5037), timeout=timeout)
    for service in services:
        s.sendall(f"{len(service):04x}{service}".encode())
        status = _read(s, 4)
        if status != b"OKAY":
            message = _read(s, int(_read(s, 4), 16)).decode(errors="replace") if status == b"FAIL" else repr(status)
            s.close()
            raise AdbError(f"{service}: {message}")
    return s


def _read(s: socket.socket, n: int) -> bytes:
    data = b""
    while len(data) < n:
        part = s.recv(n - len(data))
        if not part:
            raise AdbError("the ADB server closed the connection")
        data += part
    return data


def host(query: str) -> str:
    with _connect(f"host:{query}") as s:
        return _read(s, int(_read(s, 4), 16)).decode()


if __name__ == "__main__":
    print("server version:", int(host("version"), 16))
    print("devices:", host("devices-l").strip() or "(none)")
