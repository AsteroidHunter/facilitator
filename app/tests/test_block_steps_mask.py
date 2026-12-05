"""steps.mask_secrets and steps.record (app/agent_operator/steps.py): a secret's
value in a blocked step's command is replaced by [hidden] before the step is
stored or sent. Each pattern, with made-up keys only (headers in any letter case,
name: value and name = value lines, aws configure set, escaped JSON, an address
with no user name, curl -u with the value glued on, headers with no space after
the colon, Python dicts with single quotes, d['NAME'] = value, ${NAME:-default},
commands that go on over lines ended by a backslash); a secret's name in every quoting and
joining, in which only the value goes; and paths, plain web addresses, agent.curl,
the word "token" in prose, variable references, flags that follow a secret's name
(--skip-auth --dry-run), counts of tokens (max_tokens), the { that opens an object
and words that only hold a secret word (author, tokenize, keyboard) are left alone.
Mask each line, then join; mask first, then cut.

    python3 -B -m unittest tests/test_block_steps_mask.py -v
"""

import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import steps  # noqa: E402

H = steps.HIDDEN


class Mask(unittest.TestCase):
    def check(self, text, expected):
        self.assertEqual(steps.mask_secrets(text), expected)

    def test_a_value_after_a_name_holding_a_secret_word(self):
        self.check("export API_KEY=abc123 && ls", "export API_KEY=%s && ls" % H)
        self.check("GITHUB_TOKEN=ghx run", "GITHUB_TOKEN=%s run" % H)
        self.check("client_secret='a b c' go", "client_secret=%s go" % H)
        self.check('DB_PASSWORD="two words" go', "DB_PASSWORD=%s go" % H)
        self.check("MY_PASSWD=zz", "MY_PASSWD=%s" % H)
        self.check("AWS_CREDENTIALS=zz", "AWS_CREDENTIALS=%s" % H)
        self.check("OAUTH=zz", "OAUTH=%s" % H)

    def test_a_flag_and_its_value(self):
        self.check("tool --token abc123 run", "tool --token %s run" % H)
        self.check("tool --api-key=abc123 run", "tool --api-key=%s run" % H)
        self.check("tool --password 'a b' run", "tool --password %s run" % H)

    def test_name_colon_value(self):
        self.check("api_key: abc123", "api_key: %s" % H)
        self.check("apiKey: abc123", "apiKey: %s" % H)
        self.check("password: hunter2", "password: %s" % H)

    def test_json(self):
        self.check('{"api_key": "zzz", "name": "x"}', '{"api_key": "%s", "name": "x"}' % H)
        self.check('{"token":"zzz"}', '{"token":"%s"}' % H)
        self.check('{"authToken": "zzz", "user": "bob"}', '{"authToken": "%s", "user": "bob"}' % H)

    def test_authorization_and_bearer(self):
        self.check('curl -H "Authorization: Bearer abcdef123456" x', 'curl -H "Authorization: Bearer %s" x' % H)
        self.check("curl -H 'Authorization: Basic dXNlcjpwYXNz' x", "curl -H 'Authorization: Basic %s' x" % H)
        self.check("echo Bearer abcdefghijkl", "echo Bearer %s" % H)

    def test_curl_user_and_a_password_in_an_address(self):
        self.check("curl -u bob:hunter2 https://a.test", "curl -u %s https://a.test" % H)
        self.check("curl --user bob:hunter2 https://a.test", "curl --user %s https://a.test" % H)
        self.check("git clone https://bob:hunter2@host.test/r.git", "git clone https://%s@host.test/r.git" % H)

    def test_a_header_whatever_the_case_of_its_name(self):
        self.check('curl -H "X-API-Key: abc123def" https://a.test', 'curl -H "X-API-Key: %s" https://a.test' % H)
        self.check("curl -H 'Private-Token: abc123def' x", "curl -H 'Private-Token: %s' x" % H)
        self.check('curl -H "x-api-key: abc123def" x', 'curl -H "x-api-key: %s" x' % H)
        self.check('curl -H "X-AUTH-TOKEN: abc123def" x', 'curl -H "X-AUTH-TOKEN: %s" x' % H)
        self.check('curl -H "Api-Key: abc123def" x', 'curl -H "Api-Key: %s" x' % H)
        self.check('curl -H "X-Amz-Security-Token: abc123def" x', 'curl -H "X-Amz-Security-Token: %s" x' % H)
        self.check("API_KEY: abc123def", "API_KEY: %s" % H)
        self.check("DB_PASSWORD: hunter2", "DB_PASSWORD: %s" % H)
        self.check("PrivateToken: abc123def", "PrivateToken: %s" % H)
        self.check("APIKEY: abc123def", "APIKEY: %s" % H)

    def test_name_equals_value_with_spaces_around_the_equals(self):
        self.check('api_key = "abc 123"', "api_key = %s" % H)
        self.check("password = 'hunter2'", "password = %s" % H)
        self.check("API_KEY = abc123def", "API_KEY = %s" % H)
        self.check("client.secret\t=\tabc123def", "client.secret\t=\t%s" % H)
        self.check('python3 -c \'import x; x.run(token = "abc123")\'', "python3 -c 'import x; x.run(token = %s)'" % H)

    def test_an_aws_credentials_file(self):
        self.check("[default]\naws_access_key_id = ZZZZFAKEID\naws_secret_access_key = fakefakefake/K7MDENG\n"
                   "aws_session_token = fakefaketoken\nregion = us-east-1\n",
                   "[default]\naws_access_key_id = %s\naws_secret_access_key = %s\naws_session_token = %s\n"
                   "region = us-east-1\n" % (H, H, H))
        self.check("printf 'aws_secret_access_key=fakefake' >> ~/.aws/credentials",
                   "printf 'aws_secret_access_key=%s' >> ~/.aws/credentials" % H)

    def test_aws_configure_set(self):
        self.check("aws configure set aws_secret_access_key fakefakefake/K7MDENG",
                   "aws configure set aws_secret_access_key %s" % H)
        self.check("aws configure set --profile dev aws_access_key_id ZZZZFAKEID",
                   "aws configure set --profile dev aws_access_key_id %s" % H)
        self.check("aws configure set aws_session_token 'fake token'", "aws configure set aws_session_token %s" % H)
        self.check("npm config set //registry.test/:_authToken fakefake", "npm config set //registry.test/:_authToken %s" % H)

    def test_escaped_json(self):
        self.check(r'curl -d "{\"api_key\": \"abc123\", \"user\": \"bob\"}" x',
                   r'curl -d "{\"api_key\": \"%s\", \"user\": \"bob\"}" x' % H)
        self.check(r'echo "{\"apiKey\":\"abc 123\"}"', r'echo "{\"apiKey\":\"%s\"}"' % H)
        self.check(r'x \\"token\\": \\"abc123\\" y', r'x \\"token\\": \\"%s\\" y' % H)
        # a quote escaped inside a plain JSON value does not end it early
        self.check(r'{"password": "a\"b", "n": 1}', r'{"password": "%s", "n": 1}' % H)

    def test_an_address_with_a_password_and_no_user_name(self):
        self.check("redis-cli -u redis://:s3cret@cache.test:6379/0", "redis-cli -u redis://%s@cache.test:6379/0" % H)
        self.check("REDIS=rediss://:s3cret@cache.test", "REDIS=rediss://%s@cache.test" % H)
        self.check("redis://cache.test:6379/0 and http://localhost:8877/done?box=m1",
                   "redis://cache.test:6379/0 and http://localhost:8877/done?box=m1")

    def test_curl_user_with_the_value_glued_on(self):
        self.check("curl -uuser:pass https://a.test", "curl -u%s https://a.test" % H)
        self.check("curl -sSu bob:hunter2 https://a.test", "curl -sSu %s https://a.test" % H)
        self.check("curl -fsSLu'bob:hunter2' https://a.test", "curl -fsSLu%s https://a.test" % H)
        self.check("curl --user=bob:hunter2 https://a.test", "curl --user=%s https://a.test" % H)
        self.check("curl -s -H 'a: b' -ubob:hunter2 https://a.test", "curl -s -H 'a: b' -u%s https://a.test" % H)
        for text in ("curl -sSL -o out.txt https://example.com/upload", "curl -X PUT -T file.txt https://a.test/up",
                     "curl --upload-file x --user-agent me https://a.test", "curl -s -u $USER:$PASS https://a.test",
                     "curl -fsSL -H 'Accept: x' --url https://a.test/u"):
            self.check(text, text)

    def test_a_header_with_no_space_after_the_colon_or_a_one_word_name(self):
        self.check("curl -H 'X-Api-Key:abc123' x", "curl -H 'X-Api-Key:%s' x" % H)
        self.check('curl -H "x-api-key:abc123" x', 'curl -H "x-api-key:%s" x' % H)
        self.check("API_KEY:abc123", "API_KEY:%s" % H)
        self.check("curl -H 'apikey: abc123' x", "curl -H 'apikey: %s' x" % H)
        self.check("curl -H 'Token: abc123' x", "curl -H 'Token: %s' x" % H)
        self.check("curl -H 'token: abc123' x", "curl -H 'token: %s' x" % H)
        self.check("curl -H 'Authorization:abc123' x", "curl -H 'Authorization:%s' x" % H)
        self.check("curl --header 'X-Secret-Key : abc 123' x", "curl --header 'X-Secret-Key : %s' x" % H)
        self.check("curl --header=X-Auth-Token:abc123 x", "curl --header=X-Auth-Token:%s x" % H)
        self.check("curl -sH 'Private-Token:abc123' -H 'Accept: json' x", "curl -sH 'Private-Token:%s' -H 'Accept: json' x" % H)

    def test_a_python_dict_with_single_quotes(self):
        self.check("python3 -c \"d = {'api_key': 'abc123'}\"", "python3 -c \"d = {'api_key': '%s'}\"" % H)
        self.check("headers={'X-API-Key': 'abc123'}", "headers={'X-API-Key': '%s'}" % H)
        self.check("{'token': 'abc123'}", "{'token': '%s'}" % H)
        self.check("{'user': 'bob', 'password': 'two words', 'n': 1}", "{'user': 'bob', 'password': '%s', 'n': 1}" % H)
        self.check("{'secret': 'it\\'s', 'n': 1}", "{'secret': '%s', 'n': 1}" % H)
        self.check("{'Authorization': 'Bearer abc'}", "{'Authorization': '%s'}" % H)
        self.check("{'key' => 'abc123'}", "{'key' => '%s'}" % H)

    def test_only_the_value_goes_never_a_flag_or_word_after_it(self):
        self.check("tool --skip-auth --dry-run deploy", "tool --skip-auth --dry-run deploy")
        self.check("tool --token --dry-run deploy", "tool --token --dry-run deploy")
        self.check("tool --token abc123 --dry-run deploy", "tool --token %s --dry-run deploy" % H)
        self.check("tool --password=abc123 --dry-run deploy", "tool --password=%s --dry-run deploy" % H)
        self.check("tool --auth-token 'a b' -v deploy", "tool --auth-token %s -v deploy" % H)
        self.check("tool --no-auth deploy --key=abc1 now", "tool --no-auth deploy --key=%s now" % H)
        self.check("TOKEN= npm test", "TOKEN= npm test")
        self.check("TOKEN=abc npm test", "TOKEN=%s npm test" % H)
        self.check("tool --api-key abc123; echo done", "tool --api-key %s; echo done" % H)
        self.check("docker login -u bob --password-stdin < pw.txt", "docker login -u bob --password-stdin < pw.txt")
        self.check("git commit -m 'check token: handling' --no-verify", "git commit -m 'check token: handling' --no-verify")

    def test_a_value_that_is_only_yes_no_true_false_on_off_none_or_null_stays(self):
        for word in ("yes", "no", "true", "false", "on", "off", "none", "null", "NO", "True", "'no'", '"false"'):
            for text in ("ssh -o PasswordAuthentication=%s host" % word, "tool --auth %s x" % word,
                         "tool --token=%s x" % word, "API_KEY=%s x" % word, '{"token": %s}' % word.strip("'\""),
                         "{'password': %s}" % word, "-H 'X-Auth: %s'" % word):
                self.check(text, text)
        self.check("ssh -o StrictHostKeyChecking=accept-new -o HostKeyAlgorithms=ssh-ed25519 host",
                   "ssh -o StrictHostKeyChecking=accept-new -o HostKeyAlgorithms=ssh-ed25519 host")

    def test_every_secret_name_in_every_quoting_hides_only_its_value(self):
        value = "fakeV4lue9"
        names = ("api_key", "API_KEY", "X-Api-Key", "x-auth-token", "token", "Token", "TOKEN", "secret", "password",
                 "GITHUB_TOKEN", "auth", "myAuthToken", "client-secret", "DB_PASS", "apikey", "private.key",
                 "aws_secret_access_key", "SECRET_KEY_BASE", "refresh_token", "oauth")
        forms = ("{n}={v}", "{n} = {v}", "{n}='{v}'", '{n}="{v}"', "{n} = '{v}'", "--{n} {v}", "--{n}={v}",
                 "--{n} '{v}'", "{n}:{v}", "-H '{n}: {v}'", '-H "{n}:{v}"', "-H {n}:{v}", "--header '{n} : {v}'",
                 '{{"{n}": "{v}"}}', "{{'{n}': '{v}'}}", '{{"{n}":"{v}"}}', '{{"{n}": {v}}}', '{{\\"{n}\\": \\"{v}\\"}}',
                 '{{\\\\"{n}\\\\": \\\\"{v}\\\\"}}', "{n}={v}&other=1", "?a=1&{n}={v}", "{n}: '{v}'")
        for name in names:
            for form in forms:
                text = "before " + form.format(n=name, v=value) + " after"
                masked = steps.mask_secrets(text)
                self.assertNotIn(value, masked, text)
                self.assertTrue(masked.startswith("before ") and masked.endswith(" after"), (text, masked))
                self.assertIn(H, masked, text)
                self.assertEqual(steps.mask_secrets(masked), masked, text)
        # a name that is not clearly a name stays a word in a sentence, unless it has a quote, a header or a line to itself
        for name in ("token", "key", "Auth"):
            text = "echo the %s: rotate it" % name
            self.check(text, text)
        self.check("token: abc123\nname: bob", "token: %s\nname: bob" % H)
        self.check("  - key: abc123", "  - key: %s" % H)
        self.check("Password: hunter2 and more", "Password: %s and more" % H)
        self.check("the Secret: hunter2 is", "the Secret: %s is" % H)

    def test_a_name_with_a_secret_word_inside_another_word_is_left_alone(self):
        for text in ("author=bob", "--author=bob run", "git log --author bob", "author: bob", "tokenize=true x",
                     "tokenizer = AutoTokenizer.from_pretrained(m)", "keyboard=us", "--keyboard-layout us", "keyboard: us",
                     "monkey=banana", "turkey: dinner", "hockey = 1", "authority=local", "authenticate=later x",
                     "AuthorizedKeysFile=none y", "keychain=login", "--use-keychain host", "--sort-keys data.json",
                     "gpg --list-keys me", "authors: a, b", "secretary: sam", "passage = 3", "compass: north",
                     "--token-file ./t.txt", "--password-file=./p.txt", "KEY_FILE=./k.pem", "--key-type ed25519",
                     "TOKEN_URL=https://a.test/t", "auth_method=password", "--secret-name my-secret x",
                     "ssh -o PasswordAuthentication=no host", "ssh -o PubkeyAuthentication=yes host", "PWD=/home/a",
                     "git config credential.helper store", "git config user.name 'A B'", "--no-password x", "--skip-auth y",
                     "--disable-auth now", "tool --list-secrets x", "{'author': 'bob'}", '{"tokenize": "x"}'):
            self.check(text, text)

    def test_config_set_by_aws_git_and_npm(self):
        self.check("git config --global user.token abc123 && git config user.name x",
                   "git config --global user.token %s && git config user.name x" % H)
        self.check("aws configure set aws_secret_access_key abc && aws configure set aws_session_token def",
                   "aws configure set aws_secret_access_key %s && aws configure set aws_session_token %s" % (H, H))
        self.check("npm config set //registry.test/:_authToken=abc123", "npm config set //registry.test/:_authToken=%s" % H)
        self.check("git config --get user.token", "git config --get user.token")
        self.check("aws configure set --profile dev region us-east-1", "aws configure set --profile dev region us-east-1")

    def test_a_command_that_goes_on_over_lines_ended_by_a_backslash(self):
        self.check("curl -X POST https://a.test \\\n  -u bob:hunter2", "curl -X POST https://a.test \\\n  -u %s" % H)
        self.check("curl -s \\\n  --user bob:hunter2 x", "curl -s \\\n  --user %s x" % H)
        self.check("curl -s -u \\\n  bob:hunter2 x", "curl -s -u \\\n  %s x" % H)
        self.check("aws configure set \\\n  aws_secret_access_key fakefake", "aws configure set \\\n  aws_secret_access_key %s" % H)
        self.check("aws configure set aws_session_token \\\n  fakefake", "aws configure set aws_session_token \\\n  %s" % H)
        self.check("git config --global \\\n  user.token abc123", "git config --global \\\n  user.token %s" % H)
        self.check("tool --token \\\n  abc123 \\\n  --dry-run", "tool --token \\\n  %s \\\n  --dry-run" % H)
        self.check("curl -H \\\n  'token: abc123' x", "curl -H \\\n  'token: %s' x" % H)
        for text in ("tool --skip-auth \\\n  --dry-run deploy", "tool --token \\\n  --dry-run deploy",
                     "curl -s \\\n  -o out.txt https://a.test", "aws configure set \\\n  region us-east-1"):
            self.check(text, text)

    def test_a_default_in_braces_hides_only_the_default_and_keeps_the_braces(self):
        for text in ("echo ${API_KEY:-}", 'TOKEN="${GITHUB_TOKEN:-}" x', "${API_KEY:?missing} x", "${TOKEN:+set} x",
                     "${API_KEY:-$OTHER}", "${HOME:-/tmp} x"):
            self.check(text, text)
        self.check("x ${API_KEY:-abc123} y", "x ${API_KEY:-%s} y" % H)
        self.check("TOKEN=${GITHUB_TOKEN=abc123} y", "TOKEN=${GITHUB_TOKEN=%s} y" % H)

    def test_a_count_of_tokens_is_no_secret(self):
        for text in ("max_tokens=200", "model.generate(max_new_tokens=200)", "claude -p --max-tokens 100",
                     '{"max_tokens": 100, "input_tokens": 5}', "num_tokens = 5", "MAX_TOKENS: 4096",
                     '{"tokens": ["a", "b"]}'):
            self.check(text, text)
        self.check('{"max_tokens": 100, "api_key": "abc123"}', '{"max_tokens": 100, "api_key": "%s"}' % H)

    def test_a_value_set_by_its_name_in_brackets(self):
        self.check("os.environ['API_KEY'] = 'abc123'", "os.environ['API_KEY'] = '%s'" % H)
        self.check('cfg["token"]="abc123"', 'cfg["token"]="%s"' % H)
        self.check("headers['X-Api-Key'] = abc123", "headers['X-Api-Key'] = %s" % H)
        for text in ("if d['token'] == 'abc': x", "d['token'] = None", "print(d['name'])"):
            self.check(text, text)

    def test_a_value_that_opens_an_object_or_a_list_leaves_the_names_inside_to_judge(self):
        self.check('{"auth": {"token": "abc123", "user": "bob"}}', '{"auth": {"token": "%s", "user": "bob"}}' % H)
        self.check("auth = {'password': 'abc123'}", "auth = {'password': '%s'}" % H)
        self.check('{"credentials": [{"key": "abc123"}]}', '{"credentials": [{"key": "%s"}]}' % H)
        self.check("TOKEN='{\"a\": 1}'", "TOKEN=%s" % H)

    def test_the_shapes_of_known_keys(self):
        for key in ("sk-ant-api03-abcdefghijklmnop", "sk-" + "a1B2" * 8, "ghp_" + "a" * 36, "github_pat_" + "A1" * 20,
                    "xoxb-1234-abcdefgh", "AKIA" + "ABCDEFGHIJKLMNOP", "AIza" + "x" * 35,
                    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123_-"):
            self.check("echo " + key + " now", "echo %s now" % H)

    def test_a_private_key_block(self):
        pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIabc\ndef\n-----END RSA PRIVATE KEY-----"
        self.check("echo '%s' > k" % pem, "echo '%s' > k" % H)
        self.check("echo '-----BEGIN PRIVATE KEY-----\nMIIabc", "echo '%s" % H)

    def test_things_that_are_not_secrets_are_left_alone(self):
        for text in ("cat /Users/a/PycharmProjects/keyboard/notes.txt", "curl https://example.com/a/b?c=1&d=2",
                     "cat agent.curl", "curl -K agent.curl -X POST http://127.0.0.1:8877/done?box=m1",
                     "echo the token: rotate it, the key matters", "git push -u origin main", "ls -la ~/.ssh",
                     "grep -rn token app/", "echo $API_KEY and TOKEN=$(cat tok) and --token $T",
                     "curl -H 'Authorization: Bearer $TOKEN' x", "tool --keep-going now", "ssh://git@host.test/r.git",
                     "echo password and secret in a sentence", "if password == other: x = 5", "total = 3 and key = $KEY",
                     "token = $T", "Note: the key matters", "region = us-east-1", "aws configure set region us-east-1",
                     "curl -H 'Accept: application/json' -H 'X-Request-Id: 12' x", "Content-Type: text/plain",
                     "tool --skip-auth --dry-run deploy", "ssh -o PasswordAuthentication=no host",
                     'grep "api_key=" notes.txt', "echo $TOKEN | docker login -u bob --password-stdin",
                     "curl -H \"X-Api-Key: $KEY\" -H 'token: $T' x", "export TOKEN=\"$(cat f)\" SECRET=$X"):
            self.check(text, text)

    def test_it_is_idempotent_and_takes_odd_input(self):
        once = steps.mask_secrets("export API_KEY=abc123")
        self.assertEqual(steps.mask_secrets(once), once)
        for text in ('curl -H "X-API-Key: abc123def" x', "API_KEY: abc", 'api_key = "abc 123"', "aws_secret_access_key = abc",
                     "aws configure set aws_secret_access_key abc", r'echo "{\"api_key\":\"abc\"}"',
                     "redis://:pass@h:6379", "curl -uuser:pass x", "curl -sSu user:pass x", "curl -H 'X-Api-Key:abc' x",
                     "{'api_key': 'abc'}", "git config user.token abc", "tool --token abc deploy", "token: abc\nx"):
            once = steps.mask_secrets(text)
            self.assertNotEqual(once, text)
            self.assertEqual(steps.mask_secrets(once), once)
        self.assertEqual((steps.mask_secrets(None), steps.mask_secrets(""), steps.mask_secrets(5)), ("", "", ""))

    def test_a_long_word_is_masked_without_taking_long(self):
        import time
        started = time.time()
        steps.mask_secrets("a" * 200000)
        steps.mask_secrets("a-" * 30000 + "=")
        steps.mask_secrets("A-" * 30000 + ":")
        steps.mask_secrets("token " * 30000 + "=")
        steps.mask_secrets("aws configure set " + "x" * 200000)
        steps.mask_secrets("curl " + "-s " * 60000)
        steps.mask_secrets("curl -s " * 6000)
        steps.mask_secrets("\\" * 100000 + '"')
        steps.mask_secrets("curl " + "-" + "a" * 200000)
        steps.mask_secrets("http://" + ":" * 100000)
        steps.mask_secrets("git config token " * 3000)
        steps.mask_secrets("aws configure set a " * 2600)
        steps.mask_secrets("-H 'a: " * 7000)
        steps.mask_secrets("token: " * 7000)
        steps.mask_secrets('"a": ' * 10000)
        steps.mask_secrets("api_key='a' " * 4000)
        steps.mask_secrets("token=\\\"" * 6000)
        steps.mask_secrets("--token " * 6000)
        steps.mask_secrets("token" + " " * 50000 + "=")
        self.assertLess(time.time() - started, 5)


class Record(unittest.TestCase):
    def test_the_shape(self):
        one = steps.record("c1", "ls", "List", "Bash", "Why", "carried")
        self.assertEqual(one, {"id": "c1", "name": "List", "command": "ls", "tool": "Bash", "reason": "Why",
                               "state": "carried"})
        self.assertEqual(steps.record("c2", "", None, "", None, "waiting", True),
                         {"id": "c2", "name": None, "command": "", "tool": None, "reason": None, "state": "waiting",
                          "cut": True})

    def test_name_and_reason_are_one_line_masked_and_cut(self):
        one = steps.record("c1", "x", "Set  API_KEY=abc\nnow", "Bash", "r" * 400, "carried")
        self.assertEqual(one["name"], "Set API_KEY=%s now" % H)
        self.assertEqual(len(one["reason"]), steps.NAME_SHOWN)

    def test_name_and_reason_are_masked_before_they_are_cut(self):
        key = "sk-ant-api03-abcdefghijklmnopqrstuvwx"
        one = steps.record("c1", "x", "n" * 280 + " " + key, "Bash", "r" * 290 + " " + key, "carried")
        self.assertNotIn("sk-ant", one["name"] + one["reason"])
        self.assertEqual(one["name"], "n" * 280 + " " + H)
        self.assertEqual(one["reason"], "r" * 290 + " " + H)

    def test_line_of_masks_first_and_then_cuts(self):
        for key in ("sk-ant-api03-abcdefghijklmnopqrstuvwx", "API_KEY=hunter2hunter2hunter2"):
            for lead in range(260, 300, 5):
                text = steps.line_of("x" * lead + " " + key + " tail", 300)
                self.assertNotIn("sk-ant", text)
                self.assertNotIn("hunter2", text)
                self.assertLessEqual(len(text), 300)
        self.assertEqual(steps.line_of("a  b\n c", 300), "a b c")
        self.assertEqual(steps.line_of("abcdef", 4), "abc\u2026")
        self.assertEqual((steps.line_of(None, 5), steps.line_of("", 5)), ("", ""))

    def test_line_of_masks_each_line_before_it_joins_them(self):
        self.assertEqual(steps.line_of("cat > c.yml <<EOF\ntoken: abc123\nEOF", 300), "cat > c.yml <<EOF token: %s EOF" % H)
        self.assertEqual(steps.line_of("Write it\n  - key: abc123", 300), "Write it - key: %s" % H)
        self.assertEqual(steps.line_of("curl -s \\\n  -u bob:hunter2 x", 300), "curl -s \\ -u %s x" % H)
        self.assertEqual(steps.line_of("x -H 'Authorization: Bearer\n abcdefgh1234'", 300), "x -H 'Authorization: Bearer %s'" % H)

    def test_command_of_cuts_after_masking_and_says_so(self):
        self.assertEqual(steps.command_of("a" * 10, 8000), ("a" * 10, False))
        self.assertEqual(steps.command_of("a" * 10, 4), ("aaaa", True))
        text, cut = steps.command_of("a" * (steps.RAW_LOOKED_AT + 5), 10 ** 9)
        self.assertTrue(cut)
        self.assertEqual(len(text), steps.RAW_LOOKED_AT)


if __name__ == "__main__":
    unittest.main()
