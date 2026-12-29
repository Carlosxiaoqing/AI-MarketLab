"""Offline fixtures only. No Cloudflare account, logs, or browser required."""

import io
import json
import os
import re
import runpy
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "lab-dashboard.py"
DASH = runpy.run_path(str(SCRIPT))


def jsonl(*records):
    return b"".join(json.dumps(row).encode("utf-8") + b"\n" for row in records)


def summary(group="market", total=10, errors=3, throttled=1):
    return dict(event="request_summary", group=group, total=total, errors=errors,
                throttled=throttled, meanDurationMs=123, windowMs=61000)


class DashboardTests(unittest.TestCase):
    def test_live_tail_writes_summaries_while_input_is_open_then_stops_refresh(self):
        def tail(message):
            entry = {"eventTimestamp": "2026-01-02T04:05:06Z", "logs": [
                {"message": [json.dumps(message), "private_argument"]},
            ]}
            return (json.dumps(entry, indent=4) + "\n").encode()

        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "live.html"

            def wait_for(text):
                deadline = time.monotonic() + 6
                while time.monotonic() < deadline:
                    if path.exists():
                        html = path.read_text(encoding="utf-8")
                        if text in html:
                            self.assertNotIn("private_argument", html)
                            return html
                    time.sleep(0.05)
                self.fail("Live report was not refreshed in time")

            with subprocess.Popen(
                [sys.executable, "-B", str(SCRIPT), "-", "--live", "1", "-o", str(path)],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                env=dict(os.environ, PYTHONUTF8="1"),
            ) as proc:
                try:
                    proc.stdin.write(tail({"lab": "open.review.blog"}))
                    proc.stdin.flush()
                    self.assertIn('"review","blog",1,', wait_for('"interval":1'))
                    proc.stdin.write(tail({"lab": "open.review.blog"}) + tail(summary("events")))
                    proc.stdin.flush()
                    self.assertIn('"review","blog",2,', wait_for('"events",10,3,1'))
                    out, err = proc.communicate(tail({"lab": "read.review.blog"}), timeout=5)
                finally:
                    if proc.poll() is None:
                        proc.kill()
            self.assertEqual(proc.returncode, 0, err)
            self.assertNotIn(b"private_argument", out + err)
            final = wait_for('"interval":0')
            self.assertIn('"review","blog",2,0,0,0,0,1,0,0,0', final)
            self.assertEqual(list(Path(folder).iterdir()), [path])

    def test_live_writer_does_not_replace_manually_edited_report(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "report.html"
            data = DASH["aggregate"](io.BytesIO(jsonl(summary())))
            state = DASH["save"](path, data, 5)
            path.write_bytes(b"edited by owner")
            with self.assertRaises(FileExistsError):
                DASH["save"](path, data, previous=state)
            self.assertEqual(path.read_bytes(), b"edited by owner")
            self.assertEqual(list(Path(folder).iterdir()), [path])

    def test_wrapped_events_use_local_calendar_day_and_log_time_first(self):
        start = int(datetime(2026, 1, 2, 15, 59, tzinfo=timezone.utc).timestamp())
        record = {
            "eventTimestamp": start * 1000,
            "logs": [
                {"message": [json.dumps({"lab": "open.average.direct"})]},
                {"message": [json.dumps({"lab": "run.average.direct"})],
                 "timestamp": (start + 60) * 1000},
                {"message": [json.dumps(summary())], "timestamp": start + 60},
            ],
        }
        data = DASH["aggregate"](io.BytesIO(jsonl(
            record,
            {"lab": "open.average.direct", "timestamp": "2026-01-02T15:58:45.001Z"},
            {"message": '{"lab":"query.api.github"}', "timestamp": "2026-01-03T00:00:00+08:00"},
        )))
        self.assertEqual(data["usage"], [
            ["2026-01-02", "average", "direct", 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            ["2026-01-03", "api", "github", 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            ["2026-01-03", "average", "direct", 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        ])
        self.assertEqual(data["requests"], [["2026-01-03", "market", 10, 3, 1]])

    def test_new_events_are_distinct(self):
        names = ["confirm.review", "replace.review", "command.review", "verified.key",
                 "denied.api", "success.market", "success.python", "signup.guide"]
        rows = DASH["aggregate"](io.BytesIO(jsonl(*[{"lab": k + ".blog"} for k in names])))["usage"]
        counts = {(page, action): n for _, page, _, *values in rows
                  for action, n in zip(DASH["STEPS"], values) if n}
        self.assertEqual(counts, {tuple(reversed(k.split("."))): 1 for k in names})

    def test_new_actions_and_undated_records(self):
        records = [{"lab": f"{step}.review.zhihu"} for step in
                   ("open", "read", "download", "schedule", "signup")]
        records.extend([
            {"lab": "install.ai.github", "timestamp": "not-a-timestamp"},
            {"lab": "open.ai.github", "timestamp": "2026-05-06T22:10:00"},
            {"lab": "load.ai.github"}, {"lab": "read.volume.blog"}, {"lab": "run.review.zhihu"},
        ])
        data = DASH["aggregate"](io.BytesIO(jsonl(*records)))
        self.assertEqual(data["usage"], [
            ["日期未知", "ai", "github", 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
            ["日期未知", "review", "zhihu", 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0],
        ])
        self.assertFalse(data["requests"])

    def test_request_summaries_remain_separate_and_skip_error_samples(self):
        data = DASH["aggregate"](io.BytesIO(jsonl(
            summary(), summary(total=5, errors=1), summary("upstream-sdk"),
            {"event": "request_error", "group": "market", "status": 429},
            summary(group="unexpected"), summary(group=[]), summary(throttled=5),
            summary(errors=-1), summary(errors=True), summary(total="5000"),
            summary(total=10**20), summary(errors=11),
        )))
        self.assertEqual(data["requests"], [
            ["日期未知", "market", 15, 4, 2],
            ["日期未知", "upstream-sdk", 10, 3, 1],
        ])
        self.assertFalse(data["usage"])

    def test_bad_lines_unknown_labels_and_oversized_lines_skip_cleanly(self):
        stream = io.BytesIO(
            b"\xff\nnot json\n" + b" " * (DASH["MAX_LINE"]+1)
            + jsonl({"lab": "open.review.direct"}, None, 1, [], {"logs": [None, {}]},
                    {"message": ["not json", {"lab": "run.average.blog"}]},
                    {"lab": "open.review.other"}, {"lab": "other.review.direct"},
                    {"lab": "open.unknown.blog"}, {"lab": "open.review.blog.extra"},
                    {"lab": ["not a string"]}, {"lab": "open.review.blog"})
        )
        data = DASH["aggregate"](stream)
        self.assertEqual(data["usage"], [["日期未知", "review", "blog", 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]])

    def cli(self, input_path, output, stdin=b""):
        return subprocess.run(
            [sys.executable, "-B", str(SCRIPT), str(input_path), "-o", str(output)],
            input=stdin, capture_output=True, timeout=10, env=dict(os.environ, PYTHONUTF8="1"),
        )

    def test_file_and_stdin_only_embed_whitelisted_totals(self):
        private = "private_fixture_not_for_output"
        raw = jsonl(
            {"lab": "read.review.csdn", "apiKey": private, "message": "</script>" + private},
            {"event": {"request": {"ip": private}}, "logs": [
                {"message": [json.dumps(dict(summary(), releaseId=private)), private]},
            ]},
            {"lab": "open.review." + private},
            {"event": "python_run", "code": private},
        )
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / (private + ".jsonl")
            source.write_bytes(raw)
            outputs = []
            for path in (source, "-"):
                output = Path(folder) / f"local-{len(outputs)}.html"
                result = self.cli(path, output, raw if path == "-" else b"")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertNotIn(private.encode(), result.stdout + result.stderr)
                page = output.read_text(encoding="utf-8")
                self.assertNotIn(private, page)
                self.assertIn("default-src 'none'", page)
                self.assertNotIn("https://", page)
                if os.name == "posix":
                    self.assertEqual(output.stat().st_mode & 0o077, 0)
                data = json.loads(re.search(r'id="data" type="application/json">(.*?)</script>', page)[1])
                self.assertEqual(data["usage"][0][3:], [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
                self.assertEqual(data["requests"][0][1:], ["market", 10, 3, 1])
                outputs.append(page)
            self.assertEqual(*outputs)
            self.assertEqual(source.read_bytes(), raw)

    def test_refuses_empty_input_and_overwriting_files(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "test.html"
            bad = self.cli("-", output, b"private_fixture\n")
            self.assertEqual(bad.returncode, 2)
            self.assertNotIn(b"private_fixture", bad.stdout + bad.stderr)
            self.assertFalse(output.exists())
            output.write_bytes(b"keep")
            valid = jsonl(summary())
            self.assertEqual(self.cli("-", output, valid).returncode, 2)
            self.assertEqual(output.read_bytes(), b"keep")
            self.assertEqual(self.cli("-", output.with_suffix(".js"), valid).returncode, 2)


if __name__ == "__main__":
    unittest.main()
