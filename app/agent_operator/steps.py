"""The whole of a step auto mode blocked, or one that waits for the person's OK,
kept as data for the board: the full command, the
agent's own description, the tool and the reason, with secrets masked.

  mask_secrets(text)   text with a secret's value in it replaced by [hidden]
  command_of(text, most)   (the masked command cut to most characters, whether it was cut)
  line_of(text, most)  text on one line, masked first and only then cut to most characters
  record(...)          one step's record, the shape the board's /steps takes

A mask, not a guarantee: it hides what it recognises, and a secret written some
other way goes through. It recognises
  - a NAME that is clearly a secret's, whatever its letter case or prefix (API_KEY,
    X-Api-Key, apiKey, GITHUB_TOKEN, client.secret, --password, aws_secret_access_key,
    DB_PASS; a part of it is key, token, secret, password, passwd, passphrase,
    credential, auth or the like, so author, tokenize and keyboard are not, nor tokens,
    a count as in max_tokens), followed by = or : (with or without spaces, also => and
    :=) or, after --name, by a space, in any quoting: none, single, double or escaped
    (JSON inside a string), also as d['NAME'] = value and as the default of
    ${NAME:-value}; only its VALUE is hidden, never a flag or a word after it (after
    --name and a space, never a value that starts with a dash), and never a $VAR or
    $(command), a value that is only yes, no, true, false, on, off, none or null, or
    the { or [ that opens an object or a list (the names inside are judged)
  - a header after -H or --header, with or without the space after its colon
  - aws configure set, git config and npm config set NAME VALUE
  - all of these also across a line ended by a backslash (the command goes on)
  - authorization headers, curl -u, a password in a web address, and the shapes of
    known keys (sk-ant-, ghp_, AKIA, a JWT, a private key block)
Whatever is cut to a length is masked first, so a cut never leaves the start of a
key in view. File names such as agent.curl stay: they hold keys but are not keys.
Nothing here logs.
"""

import re

HIDDEN = "[hidden]"
RAW_LOOKED_AT = 50000       # characters of a command the mask reads; the rest is dropped before it runs
NAME_SHOWN = 300            # characters of a step's name and of its reason that are kept

_VALUE = r"""(?:"[^"\n]*"|'[^'\n]*'|[^\s"'`;&|)]+)"""
_NOT_REFERENCE = r"(?![$]|\[hidden\]|\\\n)"      # $VAR and $(cat file) name a secret, they are not one; nor is a
                                                # \ that ends a line

# what a value can look like: a string in escaped quotes (JSON inside a string), in double or single quotes (a
# string cut short runs to the end of its line), or a bare word
_ESCAPED = r"(?P<esc>\\{1,4}[\"'])(?:(?!(?P=esc))[^\n])*(?:(?P=esc))?"
_DOUBLE = r"\"(?:[^\"\\\n]|\\.)*\"?"
_SINGLE = r"'[^'\n]*'?"
_SINGLE_ESCAPING = r"'(?:[^'\\\n]|\\.)*'?"
_BARE = r"[^\s\"'`;&|)]+"
_BARE_IN_CODE = r"(?:\[hidden\]|[^\s,}\])\"'`;&|])+"      # a bare word in JSON or a dict; [hidden] stays one word
_ANY_VALUE = "(?:" + _ESCAPED + "|" + _DOUBLE + "|" + _SINGLE + "|" + _BARE + ")"
_OP = r"(?:=>|:=|\?=|\+=|=(?!=))"          # =, and the like; never == (a comparison)
_GAP = r"(?:[ \t]|\\\n)+"                  # spaces, and a line ended by \ (the command goes on on the next line)
_HEADER_FLAG = r"(?<![\w-])(?:-[A-Za-z]*H|--header)(?:" + _GAP + "|=)"

# rules that replace a pattern whole
_PLAIN = (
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
    (re.compile(r"(\bcurl\b(?:\\\n|[^\n|;&]){0,1000}?\s(?:-[A-Za-z]*?u(?:\\\n|\s)*|--user(?:(?:\\\n|\s)+|=)))"
                + _NOT_REFERENCE + _VALUE),
     r"\1" + HIDDEN),
)

# rules found by a pattern with a "lead" group (what stays: the name and what joins it to its value) and a "value"
# group, then decided by a function: it gives what replaces the whole match, or None to leave it. A match that is
# left is searched on from the end of its lead, so a value never hides a name inside it.
_NAME = r"(?P<name>[\w.-]{1,120})"
_QUOTED_NAME = re.compile(      # "api_key": "x", 'api_key': 'x', \"api_key\": \"x\", os.environ['API_KEY'] = 'x' (also =>)
    r"(?P<lead>(?P<nq>\\{1,4}[\"']|[\"'])(?P<name>[\w.-]{1,120})(?P=nq)\]?[ \t]*(?:=>|:|=(?!=))[ \t]*)"
    r"(?P<value>" + _ESCAPED + "|" + _DOUBLE + "|" + _SINGLE_ESCAPING + "|" + _BARE_IN_CODE + ")")
_HEADER_QUOTED = re.compile(    # -H 'X-Api-Key: x', -H "token:x"
    r"(?P<lead>" + _HEADER_FLAG + r"(?P<q>[\"'])(?P<name>[A-Za-z0-9][\w.-]{0,100})[ \t]*:[ \t]*)"
    r"(?P<value>(?:(?!(?P=q))[^\n])*)")
_HEADER_BARE = re.compile(      # -H X-Api-Key:x
    r"(?P<lead>" + _HEADER_FLAG + r"(?P<name>[A-Za-z0-9][\w.-]{0,100})[ \t]*:[ \t]*)(?P<value>" + _BARE + ")")
_DEFAULT = re.compile(          # ${API_KEY:-x}, ${TOKEN=x}: only the default is a value, and the braces stay
    r"(?P<lead>\$\{(?P<name>\w{1,120}):?[-=])(?P<value>[^}\s\"'`$]+)(?=\})")
_ASSIGNED = re.compile(         # NAME=value, NAME = value, --name=value
    r"(?P<lead>(?<![\w.-])(?<!\$\{)" + _NAME + r"(?:" + _OP + r"|[ \t]+" + _OP + r"[ \t]*))(?P<value>" + _ANY_VALUE + ")")
_FLAG_VALUE = re.compile(       # --name value
    r"(?P<lead>(?<![\w.-])(?P<name>--[A-Za-z][\w.-]{0,120})" + _GAP + r")(?P<value>(?![-<>|&;]|\\\n)" + _ANY_VALUE + ")")
_COLON = re.compile(            # name: value, name:value
    r"(?P<lead>(?<![\w.$/\\:-])(?<!\$\{)" + _NAME + r"[ \t]*:(?:(?P<sp>[ \t]+)|(?![ \t/\\:])))(?P<value>" + _ANY_VALUE
    + ")")
_CONFIG_SET = re.compile(       # aws configure set NAME value, git config NAME value, npm config set NAME value
    r"(?P<lead>\b(?:aws\s+configure\s+set|(?:git|npm|yarn|pnpm)\s+config(?:\s+set)?|config(?:ure)?\s+set)\b)"
    r"(?P<rest>(?:\\\n|[^\n;&|]){0,1000})")
_WORD = re.compile(r"\"(?:[^\"\\]|\\.)*\"?|'[^']*'?|(?:(?!\\\n)[^\s\"'])+")      # a \ that ends a line is no word
_GAP_ONLY = re.compile(_GAP)

_PARTS = re.compile(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+")      # key, Key, KEY of API_KEY, apiKey, X-Api-Key
_OPENING = re.compile(r"\\{1,4}[\"']|[\"']|")
_REFERENCE = re.compile(r"(?:[A-Za-z]+[ \t]+)?\$")               # $VAR, $(cat f), Bearer $TOKEN
_PLAIN_WORDS = {"yes", "no", "true", "false", "on", "off", "none", "null", "nil"}
_SECRET_WORDS = {"key", "secret", "secrets", "token", "password", "passwords", "passwd", "passphrase",
                 "credential", "credentials", "auth", "oauth", "bearer", "jwt"}       # "tokens" counts (max_tokens)
_SECRET_ENDINGS = ("token", "secret", "secrets", "password", "passwords", "passwd", "passphrase",
                   "credential", "credentials")                 # accesstoken, clientsecret, dbpassword
_KEY_FRONTS = ("api", "access", "private", "secret", "auth", "license", "ssh", "signing", "encryption", "master",
               "session", "client", "app", "aws", "gpg", "pgp", "service", "account", "deploy", "bearer", "admin",
               "user")                                          # apikey, privatekey; monkey and turkey are not keys
_SHORT_SECRET_WORDS = {"pass", "pwd"}                           # DB_PASS, MYSQL_PWD, but not PWD or pass alone
_ALONE_OK = {"password", "passwd", "passphrase", "secret"}      # "Password: x" says enough by itself, anywhere
_SWITCHES = {"no", "skip", "disable", "disabled", "enable", "enabled", "without", "ignore", "allow", "ask", "show",
             "hide", "print", "list", "require", "required", "is", "has", "generate", "gen"}      # --skip-auth
_NOT_A_VALUE = {"file", "files", "path", "paths", "dir", "directory", "stdin", "name", "names", "type", "types",
                "length", "size", "bits", "algorithm", "algorithms", "format", "url", "uri", "endpoint", "prompt",
                "checking", "authentication", "authentications", "helper", "store", "manager", "provider", "source",
                "mode", "method", "scheme", "policy", "enabled", "disabled", "required", "ttl", "expiry", "expires",
                "expiration", "lifetime", "timeout", "count", "limit", "max", "min", "version", "level", "header",
                "headers", "env", "var", "variable", "cmd", "command", "program", "script"}      # after the word: it describes
                # the secret (token-file, key-type, StrictHostKeyChecking, PasswordAuthentication), it is not one


def _secret_part(part, how_many, quoted):
    if part in _SECRET_WORDS or part.endswith(_SECRET_ENDINGS):
        return True
    if part in _SHORT_SECRET_WORDS:
        return how_many > 1
    if part == "authorization":
        return quoted                   # a header's value is the Authorization rule's, where the scheme stays in view
    return any(part == front + "key" for front in _KEY_FRONTS)


def _secret_name(name, quoted=False):
    """Whether name is a secret's: one of its parts (words split at _ - . and capitals) is key, token, secret,
    password, auth and the like, nothing after it says it only describes the secret (file, type, url ...) and it
    does not begin like a switch (--skip-auth). author, tokenize and keyboard are not."""
    parts = [part.lower() for part in _PARTS.findall(name[:200])]
    parts = [part for part in parts if not part.isdigit()]
    if not parts or (len(parts) > 1 and parts[0] in _SWITCHES):
        return False
    last = -1
    for number, part in enumerate(parts):
        if _secret_part(part, len(parts), quoted):
            last = number
    return last >= 0 and not any(part in _NOT_A_VALUE for part in parts[last + 1:])


def _loud(name):
    """A name that is clearly one, not a word in a sentence: it has a joiner (api_key, X-Api-Key) or a capital inside
    (apiKey, TOKEN)."""
    name = name.strip("_.-")
    return bool(re.search(r"[_.-]", name) or re.search(r"[A-Za-z0-9][A-Z]", name))


def _alone_ok(name):
    parts = [part.lower() for part in _PARTS.findall(name) if not part.isdigit()]
    return len(parts) == 1 and parts[0] in _ALONE_OK


def _starts_the_line(match):
    text, start = match.string, match.start("name")
    return not text[text.rfind("\n", 0, start) + 1:start].strip(" \t-")


def _closes_a_quote(match, value):
    """True for a quote straight after the name that closes the one before it ("api_key=" file)."""
    start = match.start("name")
    return bool(value[:1]) and value[0] in "\"'" and start > 0 and match.string[start - 1] == value[0]


def _hide(value, keep_quotes):
    """value as [hidden] (inside the quotes it had when keep_quotes), or None when it is no secret: empty, [hidden]
    already, $VAR, $(command), or only yes, no, true, false, on, off, none or null."""
    if HIDDEN in value:
        return None
    opening = _OPENING.match(value).group()
    body, closing = value[len(opening):], ""
    if opening and body.endswith(opening):
        closing, body = opening, body[:-len(opening)]
    inner = body.strip()
    if not inner or _REFERENCE.match(inner) or inner.lower() in _PLAIN_WORDS:
        return None
    if not opening and inner[:1] in "{[":
        return None                     # it opens an object or a list ({"auth": {"token": x}}): the names inside judge
    return opening + HIDDEN + closing if keep_quotes else HIDDEN


def _in_quotes(match):
    hidden = _hide(match.group("value"), True) if _secret_name(match.group("name"), True) else None
    return None if hidden is None else match.group("lead") + hidden


def _in_header(match):
    hidden = _hide(match.group("value"), False) if _secret_name(match.group("name")) else None
    return None if hidden is None else match.group("lead") + hidden


def _after_name(match):
    value = match.group("value")
    if not _secret_name(match.group("name")) or _closes_a_quote(match, value):
        return None
    hidden = _hide(value, False)
    return None if hidden is None else match.group("lead") + hidden


def _after_colon(match):
    name, value = match.group("name"), match.group("value")
    if not _secret_name(name) or _closes_a_quote(match, value):
        return None
    # with a space, the name must not be a word of a sentence ("the token: rotate it")
    if match.group("sp") and not (_loud(name) or _alone_ok(name) or value[:1] in "\"'" or _starts_the_line(match)):
        return None
    hidden = _hide(value, False)
    return None if hidden is None else match.group("lead") + hidden


def _after_config_set(match):
    rest = match.group("rest")
    words = list(_WORD.finditer(rest))[:16]      # flags, the name, its value: they come first
    for number, word in enumerate(words):
        text = word.group().strip("\"'")
        if text.startswith("-") or "=" in text or HIDDEN in text or len(text) > 200 or not _secret_name(text):
            continue
        if number + 1 == len(words) or words[number + 1].group().startswith("-"):
            return None
        value = words[number + 1]
        if not _GAP_ONLY.fullmatch(rest[word.end():value.start()]):
            return None
        hidden = _hide(value.group(), False)
        if hidden is None:
            return None
        # what it replaces ends with the value, so a later command on the same line is looked at too
        return (match.group("lead") + rest[:value.start()] + hidden, match.start("rest") + value.end())
    return None


_FOUND = ((_QUOTED_NAME, _in_quotes), (_HEADER_QUOTED, _in_header), (_HEADER_BARE, _in_header),
          (_DEFAULT, _after_name), (_ASSIGNED, _after_name), (_FLAG_VALUE, _after_name), (_COLON, _after_colon),
          (_CONFIG_SET, _after_config_set))


def _scan(pattern, decide, text):
    pieces, done, at = [], 0, 0
    while True:
        match = pattern.search(text, at)
        if match is None:
            break
        new = decide(match)
        if new is None:
            at = match.end("lead")
            continue
        end = match.end()
        if isinstance(new, tuple):
            new, end = new
        pieces.append(text[done:match.start()])
        pieces.append(new)
        done = at = end
    pieces.append(text[done:])
    return "".join(pieces)


def mask_secrets(text):
    """text with the value of every secret it recognises replaced by [hidden]."""
    if not isinstance(text, str) or not text:
        return ""
    for pattern, replacement in _PLAIN:
        text = pattern.sub(replacement, text)
    for pattern, decide in _FOUND:
        text = _scan(pattern, decide, text)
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
    for none. It reads the first RAW_LOOKED_AT characters. The lines are masked
    before they are joined (a "token: x" line), and the joined line once more (a
    header split over two lines)."""
    plain = mask_secrets(" ".join(mask_secrets(str(text or "")[:RAW_LOOKED_AT]).split()))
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
