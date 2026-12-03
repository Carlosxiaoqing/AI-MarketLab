"""Adapters for the host HTTP broker; Docker network isolation enforces policy."""
import base64
import json
import sys
import threading
_control_input = sys.stdin
_control_output = sys.stdout
_lock = threading.Lock()
_counter = 0

def _exchange(method, url, headers, body):
    global _counter
    if isinstance(body, str):
        body = body.encode("utf-8")
    if body is None:
        body = b""
    if not isinstance(body, bytes) or len(body) > 256 * 1024:
        raise RuntimeError("在线网络请求不支持流式上传或超过 256 KB 的内容。")
    with _lock:
        _counter += 1
        _control_output.write(json.dumps({"type": "http", "id": _counter, "request": {
            "method": method.upper(), "url": str(url), "headers": dict(headers),
            "body": base64.b64encode(body).decode("ascii")}}, ensure_ascii=True) + "\n")
        _control_output.flush()
        raw = _control_input.readline(12 * 1024 * 1024)
        if not raw or not raw.endswith("\n"):
            raise RuntimeError("运行服务网络通道已关闭。")
        reply = json.loads(raw)
        if reply.get("id") != _counter or reply.get("error"):
            raise RuntimeError(reply.get("error", "网络响应格式错误。"))
        response = reply["response"]
        return response, base64.b64decode(response["body"], validate=True)

def install():
    import requests
    import httpx
    def requests_send(session, request, **kwargs):
        try:
            response, body = _exchange(request.method, request.url, request.headers, request.body)
        except Exception as error:
            raise requests.exceptions.ConnectionError(str(error)) from error
        result = requests.Response()
        result.status_code = response["status"]
        result.headers.update(response["headers"])
        result._content = body
        result._content_consumed = True
        result.url = response["url"]
        result.request = request
        result.encoding = requests.utils.get_encoding_from_headers(result.headers) or "utf-8"
        return result

    class Transport(httpx.BaseTransport):
        def handle_request(self, request):
            try:
                response, body = _exchange(request.method, request.url, request.headers, request.read())
                return httpx.Response(response["status"], headers=response["headers"], content=body, request=request)
            except Exception as error:
                raise httpx.ConnectError(str(error), request=request) from error

    original_init = httpx.Client.__init__
    def client_init(self, *args, **kwargs):
        kwargs["transport"] = Transport()
        kwargs["mounts"] = None
        kwargs["trust_env"] = False
        original_init(self, *args, **kwargs)
    requests.sessions.Session.send = requests_send
    httpx.Client.__init__ = client_init
