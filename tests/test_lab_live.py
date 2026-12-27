import io
import json
import runpy
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "lab-live.py"
LIVE = runpy.run_path(str(SCRIPT))
MAIN = LIVE["main"]
ID = "11111111-2222-3333-4444-555555555555"
ROW = {"Environment": "Production", "Branch": "main", "Id": ID, "Status": "2 minutes ago"}


class LiveTests(unittest.TestCase):
    def test_only_completed_main_production_deployments(self):
        choose = LIVE["deployment"]
        other = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
        ignored = [dict(ROW, Id=other, Status=status) for status in ("Failed", "Active", "Success", "Canceled")]
        ignored.extend([dict(ROW, Environment="Preview"), dict(ROW, Branch="dev"), dict(ROW, Id="other")])
        self.assertIsNone(choose(ignored))
        self.assertEqual(choose(ignored + [dict(ROW, Id=other, Status="1 day ago"), ROW]), ID)
        self.assertEqual(choose([ROW, dict(ROW, Id=other, Status="just now")]), other)

    def test_preview_never_selects_production(self):
        preview = dict(ROW, Environment="Preview", Branch="daily-review", Status="1 hour ago")
        self.assertIsNone(LIVE["deployment"]([ROW], review=True))
        self.assertIsNone(LIVE["deployment"]([preview]))
        self.assertEqual(LIVE["deployment"]([preview], review=True), ID)

    def run_fixture(self, valid=True, denied=False):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        result = subprocess.CompletedProcess([], 0, json.dumps([ROW]).encode())
        fake_log = {"logs": [{"message": [json.dumps({"lab": "read.review.github"})]}],
                    "request": {"value": "private-fixture"}} if valid else {"ignored": "private-fixture"}
        fake = [sys.executable, "-c", "import sys;print('private-fixture', file=sys.stderr);print("
                + repr(json.dumps(fake_log, indent=4)) + ")"]
        terminal = io.StringIO()
        # Replace Wrangler, account access, the home directory and the browser.
        # Only the dashboard child processes the synthetic input through a real pipe.
        with patch.dict(MAIN.__globals__, CLI=SCRIPT, WRANGLER=fake), \
                patch.object(Path, "home", return_value=home), \
                patch("subprocess.run", return_value=result) as listed, \
                patch("webbrowser.open", return_value=True) as opened, redirect_stdout(terminal):
            if denied:
                listed.side_effect = subprocess.CalledProcessError(1, ["private-fixture"])
            status = MAIN()
        self.assertNotIn("private-fixture", terminal.getvalue())
        self.assertEqual(listed.call_args.kwargs["stdin"], subprocess.DEVNULL)
        self.assertEqual(listed.call_args.args[0][-6:], [
            "list", "--project-name", "quantdash-marketlab", "--environment", "production", "--json"
        ])
        return status, opened, list(home.rglob("*")), terminal.getvalue()

    def test_opens_only_local_aggregate(self):
        status, opened, files, text = self.run_fixture()
        self.assertEqual(status, 0, text)
        reports = [item for item in files if item.is_file()]
        self.assertEqual(len(reports), 1)
        opened.assert_called_once_with(reports[0].as_uri())
        self.assertIn(str(reports[0]), text)
        page = reports[0].read_text(encoding="utf-8")
        self.assertNotIn("private-fixture", page)
        self.assertIn('"review","github"', page)

    def test_no_authorization_or_no_records_does_not_open_browser(self):
        for denied in (True, False):
            status, opened, files, text = self.run_fixture(False, denied)
            self.assertEqual(status, 1)
            opened.assert_not_called()
            self.assertEqual(files, [])
            self.assertIn("权限" if denied else "没有有效记录", text)


if __name__ == "__main__":
    unittest.main()
