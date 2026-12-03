"""Browser adapters. WebAssembly/worker/CSP are the boundaries, not Python imports."""
import os
import json
import base64
import sys
import types
from quantdash import QuantDash as _UpstreamClient
import httpx
import requests
import pandas as pd
from js import XMLHttpRequest, location

os.environ["QUANTDASH_API_KEY"] = _browser_api_key
os.environ["QUANTDASH_API_BASE_URL"] = "https://api.quantdash.net"
os.environ["MARKETLAB_API_KEY"] = _browser_api_key
os.environ["MARKETLAB_API_BASE_URL"] = "https://api.quantdash.net"
_marketlab = types.ModuleType("marketlab")
_marketlab.Client = _UpstreamClient
_marketlab.__doc__ = "MarketLab runtime client compatibility entry."
sys.modules["marketlab"] = _marketlab
candles = json.loads(_browser_candles_json)
market_context = json.loads(globals().pop("_browser_market_context_json", "{}"))
del _browser_api_key, _browser_candles_json

def _browser_exchange(method, url, headers, body):
    if isinstance(body, str):
        body = body.encode("utf-8")
    body = body or b""
    if not isinstance(body, bytes) or len(body) > 256 * 1024:
        raise RuntimeError("浏览器行情请求不支持流式或超过 256 KB 的上传。")
    payload = json.dumps({"method": method.upper(), "url": str(url), "headers": dict(headers), "body": base64.b64encode(body).decode("ascii")})
    xhr = XMLHttpRequest.new()
    xhr.open("POST", str(location.origin) + "/api/browser-python/http", False)
    xhr.setRequestHeader("Content-Type", "application/json")
    xhr.setRequestHeader("X-QuantDash-Client", "browser-python")
    xhr.send(payload)
    reply = json.loads(str(xhr.responseText))
    if xhr.status != 200:
        raise RuntimeError("；".join(reply.get("stdout", ["行情服务暂不可用"])))
    return reply, base64.b64decode(reply["body"])

def _browser_requests_send(session, request, **kwargs):
    try:
        response, body = _browser_exchange(request.method, request.url, request.headers, request.body)
    except Exception as error:
        raise requests.exceptions.ConnectionError(str(error)) from error
    result = requests.Response()
    result.status_code = response["status"]
    result.headers.update(response["headers"])
    result._content, result._content_consumed = body, True
    result.url, result.request, result.encoding = response["url"], request, "utf-8"
    return result

class _BrowserTransport(httpx.BaseTransport):
    def handle_request(self, request):
        try:
            response, body = _browser_exchange(request.method, request.url, request.headers, request.read())
            return httpx.Response(response["status"], headers=response["headers"], content=body, request=request)
        except Exception as error:
            raise httpx.ConnectError(str(error), request=request) from error

_httpx_init = httpx.Client.__init__
def _browser_client_init(self, *args, **kwargs):
    kwargs.update(transport=_BrowserTransport(), mounts=None, trust_env=False)
    _httpx_init(self, *args, **kwargs)
requests.sessions.Session.send = _browser_requests_send
httpx.Client.__init__ = _browser_client_init

def _browser_result_json():
    # Inspect the last dataframe in editor globals, bounding serialization for phones.
    frames = [v for k, v in list(globals().items()) if not k.startswith("_") and isinstance(v, pd.DataFrame)]
    if not frames:
        return "{}"
    frame = frames[-1]
    view = frame.iloc[:500, :40].copy()
    for column in view.columns:
        view[column] = view[column].map(lambda v: str(v)[:200] if isinstance(v, (str, list, dict, tuple)) else v)
    # pandas handles timestamps, NaN and numpy scalars without executable HTML.
    rows = json.loads(view.to_json(orient="values", date_format="iso", default_handler=str))
    return json.dumps({"dataFrame": {"columns": [str(c)[:200] for c in view.columns], "rows": rows, "totalRows": len(frame)}})
