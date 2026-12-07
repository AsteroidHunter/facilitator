"""The board's optional Unix socket: a way in that only the account that owns the board's folder can open.

The board's own port, 127.0.0.1:8877, is a TCP port, and any program of any account on the same machine can connect to it
(the runbook says so about the Mac, and it matters more on a server other accounts use). A Unix socket is a file: whoever can
open the file can connect, and the file is in a folder only this account can enter. With `"unix_socket": true` in
run.config.json the board listens on data/run/board.sock as well as on its ports, and a connection there is treated as one on
the board's own port from this machine (server.py, BoardProtocol): the same routes, the same key checks, the same answers.
Off, which is how every board is until the setting says otherwise, nothing here runs, no folder is made and no file is left.

    found = listen(DATA)        # makes data/run/ (mode 0700) and binds data/run/board.sock (mode 0600); raises UnixSocketError
    found.sock                  # the listening socket, handed to the server next to the TCP ones
    found.close()               # closes it and removes the file, only if it is still the file this listener made

Python 3.9 and newer, standard library only.
"""

import errno
import os
import socket
import stat
import sys

FOLDER = "run"
NAME = "board.sock"
FOLDER_MODE = 0o700
SOCKET_MODE = 0o600
# sockaddr_un.sun_path holds 104 bytes on macOS and 108 on Linux, the closing NUL byte included
PATH_LIMIT = (104 if sys.platform == "darwin" else 108) - 1
BACKLOG = 128


class UnixSocketError(Exception):
    """The socket cannot be made; the text says why, in plain words."""


def wanted(config):
    """Whether run.config.json (as the dict it parsed to) asks for the socket: only a plain true does, so a typo, a
    string or a number leaves it off."""
    return isinstance(config, dict) and config.get("unix_socket") is True


def path_in(data):
    return os.path.join(os.fspath(data), FOLDER, NAME)


def _prepare_folder(folder):
    """data/run/, made for this account alone. One that is already there must be a real folder (not a link) of this
    account's; a wider mode than 0700 is taken back to it."""
    try:
        os.mkdir(folder, FOLDER_MODE)
    except FileExistsError:
        pass
    except OSError as error:
        raise UnixSocketError("the folder %s could not be made: %s" % (FOLDER, error.strerror or type(error).__name__)) from None
    try:
        info = os.lstat(folder)
        if not stat.S_ISDIR(info.st_mode):
            raise UnixSocketError("%s in the board's data folder is not a folder" % FOLDER)
        if info.st_uid != os.getuid():
            raise UnixSocketError("%s in the board's data folder belongs to another account" % FOLDER)
        if info.st_mode & 0o777 != FOLDER_MODE:
            os.chmod(folder, FOLDER_MODE)
    except OSError as error:
        raise UnixSocketError("the folder %s could not be checked: %s" % (FOLDER, error.strerror or type(error).__name__)) from None


def _clear_stale(path):
    """A socket file a board that was killed left behind goes; one something still answers on, and anything that is not
    a socket of this account's, stays and is refused."""
    try:
        info = os.lstat(path)
    except FileNotFoundError:
        return
    if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.getuid():
        raise UnixSocketError("%s is there and is not a socket of this account's" % NAME)
    probe = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        probe.settimeout(2.0)
        try:
            probe.connect(path)
        except (ConnectionRefusedError, FileNotFoundError):
            pass   # nothing listens on it: left by a board that ended without removing it
        except OSError as error:
            raise UnixSocketError("%s is there and could not be tried: %s" % (NAME, error.strerror or type(error).__name__)) from None
        else:
            raise UnixSocketError("another board is already listening on %s" % NAME)
    finally:
        probe.close()
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass


class Listener:
    def __init__(self, sock, path, ident):
        self.sock, self.path, self._ident = sock, path, ident

    def close(self):
        """Close the socket and remove its file, if the file is still the one this listener made (a board started by
        mistake on the same folder must not take a running board's away)."""
        try:
            self.sock.close()
        finally:
            try:
                info = os.lstat(self.path)
                if stat.S_ISSOCK(info.st_mode) and (info.st_dev, info.st_ino) == self._ident:
                    os.unlink(self.path)
            except OSError:
                pass


def listen(data):
    """Listen on data/run/board.sock. Raises UnixSocketError, in plain words, when it cannot: the board is asked to
    start with the socket, so one that cannot have it does not start without it."""
    path = path_in(data)
    if len(os.fsencode(path)) > PATH_LIMIT:
        raise UnixSocketError("the path of %s is longer than a Unix socket's name can be (%d bytes); keep the board in a "
                              "shorter folder, or leave unix_socket off" % (NAME, PATH_LIMIT))
    _prepare_folder(os.path.dirname(path))
    _clear_stale(path)
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        try:
            sock.bind(path)
        except OSError as error:
            if error.errno == errno.EADDRINUSE:
                raise UnixSocketError("%s is already in use" % NAME) from None
            raise UnixSocketError("%s could not be bound: %s" % (NAME, error.strerror or type(error).__name__)) from None
        try:
            os.chmod(path, SOCKET_MODE)
            sock.listen(BACKLOG)
            info = os.lstat(path)
        except OSError as error:
            try:
                os.unlink(path)
            except OSError:
                pass
            raise UnixSocketError("%s could not be made ready: %s" % (NAME, error.strerror or type(error).__name__)) from None
    except BaseException:
        sock.close()
        raise
    return Listener(sock, path, (info.st_dev, info.st_ino))
