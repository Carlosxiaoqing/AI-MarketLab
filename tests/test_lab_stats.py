"""Synthetic data only. No Cloudflare access."""

import json
import os
import runpy
import sqlite3
import subprocess
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import date
from io import StringIO
from pathlib import Path
from unittest.mock import patch

MOD = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/lab-stats.py"))
START, END = "2026-04-01", "2026-04-02"


def samples():
    db = sqlite3.connect(":memory:")
    try:
        db.execute("CREATE TABLE events(day TEXT,visitor TEXT,action TEXT,feature TEXT,source TEXT)")
        db.executemany("INSERT INTO events VALUES(?,?,?,?,?)", [
            ("2026-03-31", "outside", "view", "lab", "csdn"),
            (START, "sample-one", "view", "lab", "direct"),
            (START, "sample-one", "click", "register", "direct"),
            (START, "sample-one", "signup", "register", "direct"),
            (END, "sample-one", "show", "api", "csdn"),
            (END, "sample-one", "query", "klines", "csdn"),
            (END, "sample-two", "view", "market-report", "csdn"),
            ("2026-04-03", "outside", "signup", "register", "csdn"),
        ])
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA query_only=ON")
        statements = [s.strip() for s in MOD["sql"](START, END).split(";") if s.strip()]
        return [dict(success=True, results=[dict(row) for row in db.execute(sql)]) for sql in statements]
    finally:
        db.close()


class D1Reports(unittest.TestCase):
    def test_unique_period_and_precise_action_counts(self):
        result = subprocess.CompletedProcess([], 0, stdout=json.dumps(samples()).encode())
        with patch("subprocess.run", return_value=result) as run:
            data = MOD["normalize"](MOD["fetch"]("fixture-only", START, END))
        self.assertIn("--remote", run.call_args.args[0])
        self.assertIn("--json", run.call_args.args[0])
        self.assertEqual(run.call_args.kwargs["stdin"], subprocess.DEVNULL)
        self.assertEqual(data["daily"], [[START,3,1,1,0,1,0], [END,3,2,0,1,0,1]])
        self.assertIn(["all",2,1,1,1], data["sources"])
        self.assertIn(["csdn",2,0,0,1], data["sources"])
        self.assertEqual(len(data["usage"]), 3)
        self.assertIn(["signup","register",1,1], data["usage"])
        self.assertIn(["click","register",1,1], data["usage"])
        self.assertNotIn("sample-one", json.dumps(data))

    def test_seven_days_inclusive_and_malformed_dates(self):
        self.assertEqual(MOD["period"](None,None,date(2026,1,2)), ("2025-12-27","2026-01-02"))
        for bad in ("2025-02-29","April","2026-4-01","2026-04-01'"):
            with self.assertRaises(ValueError):
                MOD["sql"](bad, END)
        with self.assertRaises(ValueError):
            MOD["period"](END, START)

    def test_invalid_input_rejected(self):
        data = dict(start=START, end=END, daily=[], sources=[["all",0,0,0,0]], usage=[])
        for change in (dict(visitor="private"), dict(sources=[["csdn",1,1,1,1]]),
                       dict(usage=[["click","<script>",1,1]]), dict(daily=[[END,1,1,1,False,1,1]]),
                       dict(daily=[["2026-04-04",3,1,1,0,1,0]])):
            with self.assertRaises(ValueError):
                MOD["normalize"]({**data, **change})
        with self.assertRaises(ValueError):
            MOD["normalize"](data, START, START)

    def test_empty_offline_output_private_no_overwrite(self):
        with tempfile.TemporaryDirectory() as folder, patch("subprocess.run") as network:
            infile, output = Path(folder)/"input.json", Path(folder)/"stats.html"
            infile.write_text(json.dumps(dict(start=START,end=END,daily=[],sources=[],usage=[])))
            args = ["--input",str(infile),"-o",str(output)]
            with redirect_stdout(StringIO()):
                MOD["main"](args)
            html = output.read_text(encoding="utf-8")
            self.assertIn('["all", 0, 0, 0, 0]', html)
            self.assertIn("default-src 'none'", html)
            self.assertNotIn(str(infile), html)
            if os.name == "posix":
                self.assertEqual(output.stat().st_mode & 0o077, 0)
            with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
                MOD["main"](args)
            self.assertEqual(html, output.read_text(encoding="utf-8"))
            network.assert_not_called()


if __name__ == "__main__":
    unittest.main()
