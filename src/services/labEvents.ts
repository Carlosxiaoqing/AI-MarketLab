export function labSource() {
  if (navigator.doNotTrack === "1") return "direct";
  const channel = new URLSearchParams(location.search).get("utm_source") || "direct";
  return ["csdn", "zhihu", "tencent", "juejin", "blog", "github"].includes(channel)
    ? channel : "direct";
}

export function signupUrl(template: string) {
  const url = new URL("https://quantdash.net/auth/register/");
  if (navigator.doNotTrack !== "1") {
    url.search = new URLSearchParams({
      utm_source: "marketlab", utm_medium: "template",
      utm_campaign: template, utm_content: labSource(),
    }).toString();
  }
  return url.href;
}

export function trackLab(event: string, template: string) {
  if (navigator.doNotTrack === "1" || !import.meta.env.VITE_WEB_PREVIEW) return;
  void fetch("/api/lab-event", {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
    headers: { "X-QuantDash-Client": "lab" },
    body: [event, template, labSource()].join("."),
  }).catch(() => {});
}
