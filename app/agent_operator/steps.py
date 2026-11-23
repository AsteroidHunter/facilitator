"""The whole of a step auto mode blocked, or one that waits for the person's OK,
kept as data for the board: the full command, the
agent's own description, the tool and the reason, with secrets masked.

  mask_secrets(text)   text with a secret's value in it replaced by [hidden]
  command_of(text, most)   (the masked command cut to most characters, whether it was cut)
  line_of(text, most)  text on one line, masked first and only then cut to most characters
  record(...)          one step's record, the shape the board's /steps takes

A mask, not a guarantee: it hides what it recognises (a value after a name, in
any letter case, that holds KEY, TOKEN, SECRET, PASSWORD, PASSWD, CREDENTIAL or
AUTH, written NAME=value, NAME = value, --name value, name: value (a header, YAML),
in JSON (escaped too) or after aws configure set; authorization headers, curl -u,
a password in a web address, and the shapes of known keys), and a secret written
some other way goes through. Whatever is cut to a length is masked first, so a cut
never leaves the start of a key in view. File names such as agent.curl
stay: they hold keys but are not keys. Nothing here logs.
"""

import re

HIDDEN = "[hidden]"
RAW_LOOKED_AT = 50000       # characters of a command the mask reads; the rest is dropped before it runs
NAME_SHOWN = 300            # characters of a step's name and of its reason that are kept

_WORDS = r"(?:key|token|secret|passw(?:or)?d|credential|auth)"
_NAME = r"[\w-]{0,60}" + _WORDS + r"[\w-]{0,60}"
_VALUE = r"""(?:"[^"\n]*"|'[^'\n]*'|[^\s"'`;&|)]+)"""
_NOT_REFERENCE = r"(?![$]|\[hidden\])"      # $VAR and $(cat file) name a secret, they are not one

_QUOTES = r"\\{1,4}\""                     # a quote with up to four backslashes before it: JSON inside a string

_MASKS = (
    # private key blocks, whole (to the end of the text when it was cut)
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S), HIDDEN),
    # the shapes of known keys
    (re.compile(r"\bsk-ant-[\w-]{8,}"), HIDDEN),
    (re.compile(r"\bsk-[A-Za-z0-9][A-Za-z0-9_-]{19,}"), HIDDEN),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}"), HIDDEN),
    (re.compile(r"\bgithub_pat_[\w]{20,}"), HIDDEN),
    (re.compile(r"\bxox[a-z]-[\w-]{8,}"), HIDDEN),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), HIDDEN),
    (re.compile(r"\bAIza[\w-]{30,}"), HIDDEN),
    (re.compile(r"\beyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]+"), HIDDEN),
    # a password in a web address, with or without a user name (redis://:pass@host)
    (re.compile(r"(?i)(\b[a-z][a-z0-9+.-]{0,20}://)[^/\s:@\"']*:[^/\s@\"']+@"), r"\1" + HIDDEN + "@"),
    # Authorization: Bearer x, Authorization: x, and a bare Bearer x
    (re.compile(r"(?i)(\bauthorization\s*[:=]\s*(?:(?:bearer|basic|token)\s+)?)(?!(?:bearer|basic|token)\s)" + _NOT_REFERENCE + r"[^\s\"'`;&|)]+"),
     r"\1" + HIDDEN),
    (re.compile(r"(?i)(\bbearer\s+)" + _NOT_REFERENCE + r"[A-Za-z0-9._~+/=-]{8,}"), r"\1" + HIDDEN),
    # curl -u user:pass, also -uuser:pass, -sSu user:pass and --user=user:pass
    (re.compile(r"(\bcurl\b[^\n|;&]{0,1000}?\s(?:-[A-Za-z]*?u\s*|--user(?:\s+|=)))" + _NOT_REFERENCE + _VALUE), r"\1" + HIDDEN),
    # JSON: "api_key": "value", and JSON inside a string: \"api_key\": \"value\"
    (re.compile(r"(?i)(\"" + _NAME + r"\"\s*:\s*)" + r"\"(?![$]|\[hidden\])(?:[^\"\\\n]|\\.)*\""), r'\1"' + HIDDEN + '"'),
    (re.compile(r"(?i)(" + _QUOTES + _NAME + _QUOTES + r"\s*:\s*" + _QUOTES + r")"
                + r"(?![$]|\[hidden\])(?:(?!" + _QUOTES + r")[^\n])*"), r"\1" + HIDDEN),
    # NAME=value and NAME = value (Python, an AWS credentials file), --name value or --name=value
    (re.compile(r"(?i)((?<![\w$-])" + _NAME + r"[ \t]*=(?!=)[ \t]*)" + _NOT_REFERENCE + _VALUE), r"\1" + HIDDEN),
    (re.compile(r"(?i)(--" + _NAME + r"(?:=|\s+))" + _NOT_REFERENCE + _VALUE), r"\1" + HIDDEN),
    # aws configure set NAME value (also config set, as npm has it)
    (re.compile(r"(?i)(\b(?:aws\s+configure|config(?:ure)?)\s+set\s+(?:--[\w-]+(?:=|\s+)[^\s-]\S*\s+)*[^\s=]{0,100}?" + _WORDS
                + r"[^\s=]{0,60}\s+)" + _NOT_REFERENCE + _VALUE), r"\1" + HIDDEN),
    # name: value (a header, YAML), only for a name that is clearly one: joined (api_key, X-API-Key, Private-Token)
    # or with a capital inside (apiKey, APIKEY), in any case, never the word alone in prose
    (re.compile(r"((?<![\w-])[A-Za-z][A-Za-z0-9]{0,29}(?:[_-][A-Za-z0-9]{1,30}){1,5}\s*:\s+)" + _NOT_REFERENCE + _VALUE), None),
    (re.compile(r"(?i)(\b(?:passw(?:or)?d|secret)\s*:\s+)" + _NOT_REFERENCE + _VALUE), r"\1" + HIDDEN),
    (re.compile(r"((?<![\w-])[A-Za-z]{1,30}[A-Z][A-Za-z]{0,40}\s*:\s+)" + _NOT_REFERENCE + _VALUE), None),
)
_HOLDS_NAME = re.compile(r"(?i)" + _WORDS)


def _compound(match):
    """The mask for a name with a joiner or a capital inside: only one that holds a secret word."""
    name = match.group(1)
    return match.group(0) if not _HOLDS_NAME.search(name) else name + HIDDEN


def mask_secrets(text):
    """text with the value of every secret it recognises replaced by [hidden]."""
    if not isinstance(text, str) or not text:
        return ""
    for pattern, replacement in _MASKS:
        text = pattern.sub(replacement if replacement is not None else _compound, text)
    return text


def command_of(text, most):
    """(text masked, then cut to most characters, whether anything was cut). A
    command the mask did not read to its end counts as cut."""
    if not isinstance(text, str):
        return "", False
    cut = len(text) > RAW_LOOKED_AT
    plain = mask_secrets(text[:RAW_LOOKED_AT])
    if len(plain) > most:
        plain, cut = plain[:most], True
    return plain, cut


def line_of(text, most):
    """text on one line, masked first and only then cut to most characters with
    the cut marked by an ellipsis, so a cut never shows the start of a key; ''
    for none. It reads the first RAW_LOOKED_AT characters of the one line."""
    plain = mask_secrets(" ".join(str(text or "").split())[:RAW_LOOKED_AT])
    return plain if len(plain) <= most else plain[:most - 1].rstrip() + "\u2026"


def _short(text, most):
    return line_of(text, most) or None


def record(ident, command, name, tool, reason, state, cut=False):
    """One step as the board keeps it: {id, name, command, tool, reason, state},
    and "cut": true when the command went on past what is kept. command is
    already masked and cut (command_of); name and reason are made one line,
    masked and cut here."""
    one = {"id": ident, "name": _short(name, NAME_SHOWN), "command": command or "",
           "tool": tool if isinstance(tool, str) and tool else None,
           "reason": _short(reason, NAME_SHOWN), "state": state}
    if cut:
        one["cut"] = True
    return one
