"""Run the installed Pages tail and the private dashboard without saving raw logs."""

import argparse
import json
import re
import subprocess
import sys
import tempfile
import time
import webbrowser
from contextlib import suppress
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "node_modules/wrangler/wrangler-dist/cli.js"
PROJECT = ["--project-name", "quantdash-marketlab", "--environment", "production"]
WRANGLER = ["node", "--no-warnings", str(CLI), "pages", "deployment"]
SCALES = {"second": 1, "minute": 60, "hour": 3600, "day": 86400,
          "week": 604800, "month": 2628000, "year": 31536000}


def deployment(rows, review=False):
    expected = ("Preview", "daily-review") if review else ("Production", "main")
    # Wrangler's list translates success + ended_on to an English relative time.
    # Other stages are title-cased status strings. Preserve list order for ties.
    candidates = []
    for row in rows if isinstance(rows, list) else ():
        if not isinstance(row, dict) or (row.get("Environment"), row.get("Branch")) != expected:
            continue
        identifier, status = row.get("Id"), row.get("Status")
        if not isinstance(identifier, str) or not re.fullmatch(
            r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", identifier, re.I
        ):
            continue
        if not isinstance(status, str):
            continue
        match = re.fullmatch(r"([0-9]{1,5}) (second|minute|hour|day|week|month|year)s? ago", status)
        if status == "just now":
            candidates.append((0, identifier))
        elif match:
            candidates.append((int(match[1]) * SCALES[match[2]], identifier))
    return min(candidates, key=lambda item: item[0])[1] if candidates else None


def stop(proc):
    if proc and proc.poll() is None:
        with suppress(ProcessLookupError):
            proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def stream(identifier, output, project):
    # No TTY: Wrangler cannot launch an interactive authentication flow.
    tail = subprocess.Popen(
        WRANGLER + ["tail", identifier, *project, "--format", "json"], cwd=ROOT,
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    )
    report = None
    opened = False
    try:
        report = subprocess.Popen(
            [sys.executable, "-B", str(ROOT / "scripts/lab-dashboard.py"), "-",
             "--live", "30", "-o", str(output)],
            stdin=tail.stdout, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        tail.stdout.close()
        print("等待量研台的有效事件或请求汇总。按 Ctrl+C 停止。", flush=True)
        notice = time.monotonic() + 30
        while True:
            finished = report.poll() is not None
            if not opened and output.is_file() and output.stat().st_size > 0:
                opened = True
                print(f"本地报告每 30 秒刷新，文件位于 {output}", flush=True)
                with suppress(OSError, webbrowser.Error):
                    if webbrowser.open(output.as_uri()):
                        continue
                print("请手动打开上述本地文件。", flush=True)
            if finished:
                break
            if not opened and time.monotonic() >= notice:
                print("尚未收到有效记录，继续等待。可在量研台打开一个模板后再看。", flush=True)
                notice = float("inf")
            time.sleep(0.25)
        if tail.poll() not in (0, None):
            print("日志流已中断，请核对 Cloudflare 日志读取权限、所选部署和网络。")
            return 1
        if not opened:
            print("本次日志流没有有效记录，未生成报告。")
            return 1
        if report.returncode:
            print("更新已停止，请检查本机保存权限及报告文件是否被修改。")
            return 1
        print("日志流已结束，本地报告已停止刷新。")
        return 0
    finally:
        tail.stdout.close()
        stop(tail)
        if report:
            with suppress(subprocess.TimeoutExpired):
                report.wait(timeout=5)
            stop(report)


def main(review=False):
    project = [*PROJECT[:-1], "preview" if review else "production"]
    if not CLI.is_file():
        print("未找到仓库安装的 Wrangler，请在项目根目录运行 npm ci 后重试。")
        return 1
    try:
        result = subprocess.run(
            WRANGLER + ["list", *project, "--json"], cwd=ROOT, timeout=45,
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            check=True,
        )
        identifier = deployment(json.loads(result.stdout), review)
    except (OSError, subprocess.SubprocessError, ValueError):
        print("无法读取指定部署。请确认 Wrangler 已登录，账号有 Pages 权限，并检查 Node 与网络。")
        return 1
    if not identifier:
        print("指定分支没有可确认已成功完成的部署，未启动日志流。")
        return 1
    try:
        folder = Path(tempfile.mkdtemp(dir=Path.home(), prefix="QuantDash-Lab-"))
        try:
            return stream(identifier, folder / "dashboard.html", project)
        finally:
            with suppress(OSError):
                folder.rmdir()  # Only the new, empty directory if nothing was received.
    except OSError:
        print("启动失败，请检查运行环境及个人目录的写入权限。")
        return 1


if __name__ == "__main__":
    try:
        parser = argparse.ArgumentParser(description="量研台本地实时看板")
        parser.add_argument("--review", action="store_true", help="仅查看 daily-review 分支的预览日志")
        raise SystemExit(main(parser.parse_args().review))
    except KeyboardInterrupt:
        print("已停止读取日志。")
