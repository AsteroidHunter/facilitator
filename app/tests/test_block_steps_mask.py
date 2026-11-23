"""steps.mask_secrets and steps.record (app/agent_operator/steps.py): a secret's
value in a blocked step's command is replaced by [hidden] before the step is
stored or sent. Each pattern, with made-up keys only (headers in any letter case,
name: value and name = value lines, aws configure set, escaped JSON, an address
with no user name, curl -u with the value glued on); and paths, plain web
addresses, agent.curl, the word "token" in prose and variable references are
left alone. Mask first, then cut.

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
                     "curl -H 'Accept: application/json' -H 'X-Request-Id: 12' x", "Content-Type: text/plain"):
            self.check(text, text)

    def test_it_is_idempotent_and_takes_odd_input(self):
        once = steps.mask_secrets("export API_KEY=abc123")
        self.assertEqual(steps.mask_secrets(once), once)
        for text in ('curl -H "X-API-Key: abc123def" x', "API_KEY: abc", 'api_key = "abc 123"', "aws_secret_access_key = abc",
                     "aws configure set aws_secret_access_key abc", r'echo "{\"api_key\":\"abc\"}"',
                     "redis://:pass@h:6379", "curl -uuser:pass x", "curl -sSu user:pass x"):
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

    def test_command_of_cuts_after_masking_and_says_so(self):
        self.assertEqual(steps.command_of("a" * 10, 8000), ("a" * 10, False))
        self.assertEqual(steps.command_of("a" * 10, 4), ("aaaa", True))
        text, cut = steps.command_of("a" * (steps.RAW_LOOKED_AT + 5), 10 ** 9)
        self.assertTrue(cut)
        self.assertEqual(len(text), steps.RAW_LOOKED_AT)


if __name__ == "__main__":
    unittest.main()
