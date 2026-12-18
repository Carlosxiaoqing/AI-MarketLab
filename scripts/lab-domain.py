"""Verify the production Pages project without modifying DNS."""

import json, os, urllib.request, urllib.error, re

project = "quantdash-marketlab"
destination = project + ".pages.dev"


class Direct(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(path):
    if not re.fullmatch(r"[a-zA-Z0-9_/?=.-]+", path):
        raise SystemExit("Invalid API path")
    req = urllib.request.Request(
        "https://api.cloudflare.com/client/v4/" + path,
        headers={
            "Authorization": "Bearer " + os.environ["CLOUDFLARE_API_TOKEN"],
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.build_opener(Direct).open(req, timeout=30) as response:
            result = json.load(response)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Cloudflare HTTP {e.code} on {path.split('/')[0]}") from None
    if not result["success"]:
        raise SystemExit("Cloudflare API refused operation")
    return result["result"]


def verify():
    if not os.getenv("CLOUDFLARE_API_TOKEN"):
        raise SystemExit("CLOUDFLARE_API_TOKEN is missing")
    account = os.getenv("CLOUDFLARE_ACCOUNT_ID")
    if not re.fullmatch("[a-f0-9]{32}", account or ""):
        raise SystemExit("Valid CLOUDFLARE_ACCOUNT_ID required")
    path = "accounts/" + account + "/pages/projects/" + project
    info = api(path)
    if info.get("subdomain") != destination or info.get("production_branch") != "main":
        raise SystemExit("Unexpected Pages target")
    print("Verified", destination, "on main")


if __name__ == "__main__":
    verify()
