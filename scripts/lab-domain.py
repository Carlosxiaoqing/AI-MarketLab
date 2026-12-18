"""Check Pages ownership and bind only the confirmed, unused QuantDash hostname."""

import argparse, json, os, urllib.request, urllib.error, re

target = "lab.quantdash.net"
project = "quantdash-marketlab"
destination = project + ".pages.dev"


class Direct(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(path, body=None):
    if not re.fullmatch(r"[a-zA-Z0-9_/?=.-]+", path):
        raise SystemExit("Invalid API path")
    req = urllib.request.Request(
        "https://api.cloudflare.com/client/v4/" + path,
        data=json.dumps(body).encode() if body else None,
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


def configure(write=False, external=False):
    if not os.getenv("CLOUDFLARE_API_TOKEN"):
        raise SystemExit("CLOUDFLARE_API_TOKEN is missing")
    account = os.getenv("CLOUDFLARE_ACCOUNT_ID")
    if not external:
        zones = api("zones?name=quantdash.net")
        if len(zones) != 1 or zones[0]["name"] != "quantdash.net":
            raise SystemExit("Zone unavailable")
        z = zones[0]
        if account and account != z["account"]["id"]:
            raise SystemExit("Account mismatch")
        account = z["account"]["id"]
    if not re.fullmatch("[a-f0-9]{32}", account or ""):
        raise SystemExit("Valid CLOUDFLARE_ACCOUNT_ID required")
    path = "accounts/" + account + "/pages/projects/" + project
    info = api(path)
    if info.get("subdomain") != destination or info.get("production_branch") != "main":
        raise SystemExit("Unexpected Pages target")
    if external:
        print("Verified Pages project. DNS managed separately.")
        if write:
            if target not in info.get("domains", []):
                api(path + "/domains", {"name": target})
            print("Domain status:", api(path + "/domains/" + target)["status"])
            print("Check CNAME", target, "->", destination)
        return
    dns = "zones/" + z["id"] + "/dns_records"
    records = api(dns + "?name=" + target)
    if any(
        r["type"] != "CNAME" or r["content"].rstrip(".") != destination for r in records
    ):
        raise SystemExit("Existing DNS record conflicts. Nothing overwritten.")
    print("Verified Pages project, account and DNS scope")
    if not write:
        return
    if target not in info.get("domains", []):
        api(path + "/domains", {"name": target})
    if not api(dns + "?name=" + target):
        api(
            dns,
            {
                "type": "CNAME",
                "name": target,
                "content": destination,
                "proxied": True,
                "ttl": 1,
            },
        )
    print("Domain status:", api(path + "/domains/" + target)["status"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--external-dns", action="store_true")
    args = parser.parse_args()
    configure(args.apply, args.external_dns)
