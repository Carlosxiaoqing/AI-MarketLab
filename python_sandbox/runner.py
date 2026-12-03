# -*- coding: utf-8 -*-
"""Run one user-supplied Python program in a fresh child process."""

import ast
import builtins
import contextlib
import io
import json
import os as host_os
import sys
import time
import types
import traceback
from collections.abc import Mapping


# Third-party dependencies are installed by the operator and explicitly approved.
ALLOWED_MODULES = {
    "numpy",
    "pandas",
    "quantdash",
    "marketlab",
    "requests",
    "openpyxl",
    "tqdm",
    # Standard-library modules useful for ordinary data analysis scripts.
    "math",
    "statistics",
    "datetime",
    "time",
    "json",
    "random",
    "re",
    "csv",
    "collections",
    "itertools",
    "functools",
    "decimal",
    "typing",
    "string",
    "traceback",
    "zoneinfo",
    "logging",
    "pprint",
    "os",  # User code receives a safe proxy exposing getenv/environ only.
}
API_KEY_ALIASES = (
    "MARKETLAB_API_KEY",
    "QUANTDASH_API_KEY",
    "API_KEY",
    "API_TOKEN",
    "QUANTDASH_TOKEN",
    "QD_API_KEY",
    "api_key",
    "token",
    "TOKEN",
)
SAFE_OS_MODULE = None
CANONICAL_API_KEY_NAME = "QUANTDASH_API_KEY"


class CredentialAliasMismatch(Exception):
    pass


class SafeEnvironment(Mapping):
    """Read-only environment view with a clear hint for mismatched credential names."""
    def __init__(self, values):
        self._values = dict(values)

    def __getitem__(self, key):
        try:
            return self._values[key]
        except KeyError:
            if self._looks_like_credential(key) and self._values.get(CANONICAL_API_KEY_NAME):
                name = str(key)[:120]
                raise CredentialAliasMismatch(
                    f"[API Key 提示] 页面已填写 MarketLab API Key，但代码读取的环境变量名“{name}”未匹配。"
                    f"请将它替换为 {CANONICAL_API_KEY_NAME} 后重新运行。"
                )
            raise

    def __iter__(self):
        return iter(self._values)

    def __len__(self):
        return len(self._values)

    @staticmethod
    def _looks_like_credential(key):
        if not isinstance(key, str):
            return False
        normalized = key.upper()
        return any(word in normalized for word in ("KEY", "TOKEN", "SECRET"))
MAX_OUTPUT_CHARS = 512 * 1024
MAX_DATAFRAME_ROWS = 5000


class LimitedOutput(io.StringIO):
    def __init__(self, limit):
        super().__init__()
        self.limit = limit
        self.truncated = False
        self.bytes_written = 0

    def write(self, value):
        encoded = value.encode("utf-8", errors="replace")
        remaining = max(0, self.limit - self.bytes_written)
        accepted = encoded[:remaining].decode("utf-8", errors="ignore")
        super().write(accepted)
        self.bytes_written += len(accepted.encode("utf-8"))
        if len(encoded) > remaining:
            self.truncated = True
        return len(value)

def check_code(code):
    try:
        tree = ast.parse(code)
    except SyntaxError as error:
        return None, f"SyntaxError: {error.msg} (line {error.lineno})"

    forbidden = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".", 1)[0]
                if root not in ALLOWED_MODULES:
                    forbidden.add(alias.name)
        elif isinstance(node, ast.ImportFrom) and node.module:
            root = node.module.split(".", 1)[0]
            if root not in ALLOWED_MODULES:
                forbidden.add(node.module)
        elif isinstance(node, ast.Name) and node.id in {
            "eval", "exec", "compile", "open", "input", "breakpoint"
        }:
            return None, f"安全限制：不允许使用 {node.id}()。"
        elif isinstance(node, ast.Attribute) and node.attr.startswith("__"):
            return None, "安全限制：不允许访问双下划线属性。"

    if forbidden:
        modules = ", ".join(sorted(forbidden))
        allowed = "、".join(sorted(ALLOWED_MODULES))
        return None, f"安全限制：不允许导入 {modules}。当前预装并允许的模块：{allowed}。"
    return tree, None


SAFE_BUILTINS = {
    name: getattr(builtins, name)
    for name in (
        "__build_class__",
        "abs", "all", "any", "ascii", "bin", "bool", "bytearray", "bytes",
        "callable", "chr", "classmethod", "complex", "dict", "divmod",
        "enumerate", "filter", "float", "format", "frozenset", "hash", "hex",
        "id", "int", "isinstance", "issubclass", "iter", "len", "list", "map",
        "max", "min", "next", "object", "oct", "ord", "pow", "print",
        "property", "range", "repr", "reversed", "round", "set", "slice",
        "sorted", "staticmethod", "str", "sum", "super", "tuple", "type", "zip",
        "Exception", "ArithmeticError", "AssertionError", "AttributeError",
        "ImportError", "IndexError", "KeyError", "NameError", "RuntimeError",
        "StopIteration", "TypeError", "ValueError", "ZeroDivisionError",
    )
}


def restricted_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = name.split(".", 1)[0]
    if root not in ALLOWED_MODULES:
        raise ImportError(
            f"安全限制：不允许导入 {name}。此运行环境只提供 requirements.txt 中预装的依赖。"
        )
    if root == "os":
        return SAFE_OS_MODULE
    return builtins.__import__(name, globals, locals, fromlist, level)


SAFE_BUILTINS["__import__"] = restricted_import


def make_safe_os_module():
    """Expose limited environment and workspace operations to user code."""
    safe_module = types.ModuleType("os")
    safe_environment = SafeEnvironment(host_os.environ)
    safe_module.getenv = lambda key, default=None: safe_environment.get(key, default)
    safe_module.environ = safe_environment

    def safe_makedirs(name, mode=0o777, exist_ok=False):
        # Each execution runs with cwd set to its own temporary work directory.
        # Keep directory creation inside that directory; server.ts removes it
        # after the Python process exits.
        workspace = host_os.path.realpath(host_os.getcwd())
        target = host_os.path.realpath(host_os.path.join(workspace, host_os.fspath(name)))
        try:
            inside_workspace = host_os.path.commonpath((workspace, target)) == workspace
        except ValueError:
            inside_workspace = False
        if not inside_workspace:
            raise PermissionError("安全限制：只能在本次运行的临时工作目录中创建文件夹。")
        host_os.makedirs(target, mode=mode, exist_ok=exist_ok)

    safe_module.makedirs = safe_makedirs
    return safe_module


def dataframe_payload(value):
    try:
        import pandas as pd

        if not isinstance(value, pd.DataFrame):
            return None
        total_rows = len(value)
        limited = value.head(MAX_DATAFRAME_ROWS).iloc[:, :100]
        normalized = json.loads(limited.to_json(orient="split", date_format="iso"))
        for row in normalized["data"]:
            for index, cell in enumerate(row):
                if isinstance(cell, (dict, list)):
                    row[index] = json.dumps(cell, ensure_ascii=False)[:2000]
                elif isinstance(cell, str):
                    row[index] = cell[:2000]
        return {
            "columns": [str(column)[:2000] for column in normalized["columns"]],
            "rows": normalized["data"],
            "totalRows": total_rows,
        }
    except (ImportError, TypeError, ValueError):
        return None


def run_user_code(payload):
    global SAFE_OS_MODULE
    code = payload.get("code", "")
    api_key = payload.get("apiKey", "")
    if not isinstance(api_key, str):
        api_key = ""
    for alias in API_KEY_ALIASES:
        if api_key:
            host_os.environ[alias] = api_key
        else:
            host_os.environ.pop(alias, None)
    SAFE_OS_MODULE = make_safe_os_module()
    SAFE_OS_MODULE.environ._values["MARKETLAB_API_BASE_URL"] = "https://api.quantdash.net"
    from quantdash import QuantDash as upstream_client
    marketlab = types.ModuleType("marketlab")
    marketlab.Client = upstream_client
    sys.modules["marketlab"] = marketlab

    if not isinstance(code, str) or not code.strip():
        return {"status": "error", "stdout": ["代码不能为空。"], "executionTimeMs": 0}

    _, validation_error = check_code(code)
    if validation_error:
        return {"status": "error", "stdout": [validation_error], "executionTimeMs": 0}

    output = LimitedOutput(MAX_OUTPUT_CHARS)
    exec_env = {
        "__builtins__": SAFE_BUILTINS,
        "__name__": "__main__",
    }
    exec_env.update({alias: api_key for alias in API_KEY_ALIASES})

    started_at = time.perf_counter()
    status = "success"
    try:
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            exec(compile(code, "<user-python-code>", "exec"), exec_env, exec_env)
    except CredentialAliasMismatch as error:
        status = "error"
        output.write(str(error))
    except BaseException:
        status = "error"
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            traceback.print_exc()

    lines = output.getvalue().splitlines() or ["[执行完成，无标准输出]"]
    if len(lines) > 2000:
        lines = lines[:2000] + ["[控制台超过 2,000 行，已截断；完整数据仍由代码处理]"]
    if output.truncated:
        lines.append(f"[控制台输出已截断：达到 {MAX_OUTPUT_CHARS // 1024} KB 上限；Python 代码本身仍继续执行]")
    result = {
        "status": status,
        "stdout": lines,
        "executionTimeMs": round((time.perf_counter() - started_at) * 1000, 2),
    }
    frame_data = dataframe_payload(exec_env.get("df"))
    if frame_data:
        result["dataFrame"] = frame_data
    return result


if __name__ == "__main__":
    broker_mode = host_os.getenv("QUANTDASH_NETWORK_BROKER") == "stdio"
    if broker_mode:
        sys.path.insert(0, host_os.path.dirname(host_os.path.abspath(__file__)))
        from network_broker import install
        install()
    raw = sys.stdin.readline(256 * 1024) if broker_mode else sys.stdin.read()
    try:
        request = json.loads(raw)
    except json.JSONDecodeError:
        request = {"code": raw}
    try:
        response = run_user_code(request)
    except BaseException as error:
        response = {
            "status": "error",
            "stdout": [f"[沙盒错误] {type(error).__name__}: {error}"],
            "executionTimeMs": 0,
        }
    api_key = request.get("apiKey", "")
    redacted = False
    def hide_key(value):
        global redacted
        if isinstance(value, str):
            if isinstance(api_key, str) and len(api_key) >= 8 and api_key in value:
                redacted = True
                return value.replace(api_key, "[KEY]")
            return value
        if isinstance(value, list):
            return [hide_key(item) for item in value]
        if isinstance(value, dict):
            return {key: hide_key(item) for key, item in value.items()}
        return value
    response["stdout"] = hide_key(response.get("stdout", []))
    if "dataFrame" in response:
        response["dataFrame"] = hide_key(response["dataFrame"])
    if redacted:
        response["stdout"].append("[已隐藏 API Key]")
    encoded = json.dumps(response, ensure_ascii=False, allow_nan=False)
    if len(encoded.encode("utf-8")) > 4 * 1024 * 1024:
        response.pop("dataFrame", None)
        response["stdout"].append("[表格预览超过结果大小限制，请缩小 df 的行列或字符串内容后重试。]")
    if broker_mode:
        sys.stdout.write(json.dumps({"type": "result", "result": response}, ensure_ascii=False, allow_nan=False) + "\n")
    else:
        sys.stdout.write(json.dumps(response, ensure_ascii=False, allow_nan=False))
