"""Uses the examples in a terminal. Build them first. It needs pyte:

    python test/terminal.py
"""

import fcntl
import os
import pty
import select
import signal
import struct
import subprocess
import tempfile
import termios
import time
from pathlib import Path

import pyte

ROOT = Path(__file__).resolve().parents[1]
TODO = ROOT / "examples/todo/target/emela/js/main.mjs"
APP = ROOT / "examples/keys/target/emela/js/main.mjs"
LIST = ROOT / "examples/list/target/emela/js/main.mjs"
PAGER = ROOT / "examples/pager/target/emela/js/main.mjs"
LEAVE = b"\x1b[?1049l"


class Terminal:
    def __init__(self, program, *args, lines=24, columns=70, cwd=None):
        self.main, side = pty.openpty()
        self.side = side  # kept open, so that its modes can be looked at after the program
        self.resize(lines, columns)
        self.modes = termios.tcgetattr(side)
        self.screen = pyte.Screen(columns, lines)
        self.stream = pyte.ByteStream(self.screen)
        self.raw = b""
        self.process = subprocess.Popen(["node", program, *args], stdin=side, stdout=side, stderr=side, cwd=cwd)

    def resize(self, lines, columns):
        fcntl.ioctl(self.main, termios.TIOCSWINSZ, struct.pack("HHHH", lines, columns, 0, 0))

    def read(self, wait):
        if select.select([self.main], [], [], wait)[0]:
            data = os.read(self.main, 65536)
            self.raw += data
            self.stream.feed(data)

    def lines(self):
        return [line.rstrip() for line in self.screen.display if line.strip()]

    def until(self, test, what):
        end = time.monotonic() + 10
        while not test():
            assert time.monotonic() < end, f"not seen: {what}\n" + "\n".join(self.lines())
            self.read(0.05)

    def shows(self, *texts, without=()):
        def test():
            page = "\n".join(self.lines())
            return all(t in page for t in texts) and not any(t in page for t in without)

        self.until(test, f"{texts} without {without}")

    def send(self, text):
        os.write(self.main, text.encode())

    def click(self, text, line_with):
        for y in range(self.screen.lines):
            row = "".join(self.screen.buffer[y][x].data for x in range(self.screen.columns))
            if line_with in row:
                # The columns, not the characters: the second half of a wide one is empty.
                x = next(
                    x
                    for x in range(self.screen.columns)
                    if "".join(self.screen.buffer[y][x + k].data for k in range(len(text))) == text
                )
                return self.send(f"\x1b[<0;{x + 1};{y + 1}M\x1b[<0;{x + 1};{y + 1}m")
        raise AssertionError(f"no line with {line_with}")

    def ends(self, code):
        self.until(lambda: self.process.poll() is not None, "the end")
        while select.select([self.main], [], [], 0.1)[0]:
            self.read(0)
        assert self.process.returncode == code, (self.process.returncode, self.raw[-500:])
        assert termios.tcgetattr(self.side) == self.modes, "the modes of the terminal are others"
        assert self.raw.count(LEAVE) == 1, self.raw[-500:]
        os.close(self.main)
        os.close(self.side)
        return self.raw.split(LEAVE)[1].decode()


def todo():
    t = Terminal(TODO)
    t.shows("What next?", "[ ] water the plants [ Remove ]", "[x] read [ Remove ]", "1 left")
    t.send("牛乳")
    t.shows("牛乳")
    # The border and the padding, and two characters of two columns.
    t.until(lambda: (t.screen.cursor.y, t.screen.cursor.x) == (2, 6), "the cursor after the text")
    assert not t.screen.cursor.hidden
    t.send("\r")
    t.shows("Saving")
    t.shows("[ ] 牛乳 [ Remove ]", "2 left", "What next?")
    t.send("\x1b[B ")
    t.shows("[x] water the plants", "1 left")
    t.click("Remove", "牛乳")
    t.shows("0 left", without=("牛乳",))
    t.resize(24, 20)
    t.screen.resize(24, 20)
    t.process.send_signal(signal.SIGWINCH)
    t.until(lambda: any(line.startswith("│ [x] water the pla") for line in t.lines()), "a narrow page")
    t.send("\x03")
    assert t.ends(0) == ""


def keys():
    t = Terminal(APP)
    t.shows("↑/k up • ↓/j down • q/ctrl+q quit", "count: 0", "[ Quit ]")
    chosen = lambda text: lambda: any(
        t.screen.buffer[y][x].reverse and "".join(t.screen.buffer[y][x + k].data for k in range(len(text))) == text
        for y in range(6)
        for x in range(40)
    )
    t.until(chosen("apple"), "apple chosen")
    t.send("jjjk\x1b[B")
    t.until(chosen("medlar"), "medlar chosen")
    # The other pane, by an arrow that the first one does not take.
    t.send("\x1b[C+++-")
    t.shows("count: 2", "+ more • - less • q/ctrl+q quit")
    t.send("\x7f")
    t.shows("count: 0")
    # A `q` in a field is typed. All at once: what the program writes back must not undo what came
    # after.
    t.send("\tqbc\x1b[D\x1b[DX\x7fY\x05z")
    t.shows("name: qYbcz.", "ctrl+q quit", without=("q/ctrl+q",))
    t.send("\x11")
    assert t.ends(0) == "bye\r\n"


def pager():
    with tempfile.TemporaryDirectory() as directory:
        (Path(directory) / "file.txt").write_text("".join(f"line {k}.\n" for k in range(100)) + "今日は晴れ．" * 9)
        t = Terminal(PAGER, "file.txt", lines=10, columns=40, cwd=directory)
        t.shows("file.txt", "line 0.", "line 5.", "q/esc quit", without=("line 6.",))
        t.send("\x1b[B")
        t.shows("line 1.", "line 6.", without=("line 0.",))
        t.send("\x1b[6~")
        t.shows("line 6.", "line 11.", without=("line 5.",))
        t.send("\x1b[<64;5;5M")
        t.shows("line 3.", "line 8.", without=("line 9.",))
        # The last line is longer than the screen is wide.
        t.send("\x1b[F")
        t.shows("line 99.", "今日は晴れ．今日は晴れ．", without=("line 90.",))
        t.resize(20, 40)
        t.screen.resize(20, 40)
        t.process.send_signal(signal.SIGWINCH)
        t.shows("line 90.", "今日は晴れ．", "q/esc quit")
        t.send("\x1b")
        assert t.ends(0) == ""


def fruits():
    t = Terminal(LIST)
    t.shows("りんご apple", "びわ loquat", "The core", "/ filter • d delete • q quit", without=("いちご",))
    t.send("jj\r")
    t.shows("Best when it is picked", "eaten: なし pear")
    # The item after it takes its place, and the pane shows it.
    t.send("d")
    t.shows("It blooms in autumn", without=("│ なし pear",))
    t.send("/")
    t.send("りん")
    t.shows("/りん", "かりん quince", "The core", without=("びわ",))
    t.until(lambda: (t.screen.cursor.y, t.screen.cursor.x) == (2, 6), "the cursor after the filter")
    t.send("\x1b[B\r\r")
    t.shows("eaten: かりん quince", "Hard and sour")
    t.send("\x1b")
    t.shows("びわ loquat")
    t.send("dddd")
    t.shows("All gone.", without=("びわ", "blooms"))
    t.send("\x03")
    assert t.ends(0) == ""


def defect():
    t = Terminal(APP)
    t.shows("[ Break ]")
    t.click("Break", "Break")
    assert "broken" in t.ends(101)


def terminated():
    t = Terminal(APP)
    t.shows("[ Quit ]")
    t.process.send_signal(signal.SIGTERM)
    assert t.ends(-signal.SIGTERM) == ""


def no_terminal():
    done = subprocess.run(["node", APP], stdin=subprocess.DEVNULL, capture_output=True, text=True)
    assert done.returncode == 101 and "not a terminal" in done.stderr and "\x1b" not in done.stdout, done


for test in (todo, keys, pager, fruits, defect, terminated, no_terminal):
    test()
    print(f"ok {test.__name__}")
