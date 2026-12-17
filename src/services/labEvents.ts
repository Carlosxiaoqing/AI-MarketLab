export function trackLab(event: string, template: string) {
  if (navigator.doNotTrack === "1" || !import.meta.env.VITE_WEB_PREVIEW) return;
  const channel =
    new URLSearchParams(location.search).get("utm_source") || "direct";
  const ref = ["csdn", "zhihu", "tencent", "juejin", "blog", "github"].includes(
    channel,
  )
    ? channel
    : "direct";
  void fetch("/api/lab-event", {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
    headers: { "X-QuantDash-Client": "lab" },
    body: [event, template, ref].join("."),
  }).catch(() => {});
}
