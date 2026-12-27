(() => {
  const $ = selector => document.querySelector(selector);
  let dnt = navigator.doNotTrack === "1" || navigator.globalPrivacyControl === true;
  try { dnt ||= localStorage.getItem("qd_no_metrics") === "1"; } catch { dnt = true; }
  const privacy = $("#privacy");
  privacy.hidden = dnt;
  privacy.addEventListener("click", () => {
    dnt = true;
    $('[data-step="signup"]').search = "";
    $('[data-step="install"]').search = "?template=ai";
    $(".back").search = "";
    try {
      localStorage.setItem("qd_no_metrics","1");
      privacy.textContent = "已关闭操作统计";
    } catch { privacy.textContent = "本次已关闭，无法保存偏好"; }
    privacy.disabled = true;
  });
  const campaign = new URLSearchParams(location.search).get("utm_source");
  const source = !dnt && ["csdn","zhihu","tencent","juejin","blog","github"].includes(campaign) ? campaign : "direct";
  const track = action => {
    if (dnt || !/^https?:$/.test(location.protocol)) return;
    void fetch("/api/lab-event", {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer", keepalive: true,
      headers: { "X-QuantDash-Client": "lab" }, body: [action, "review", source].join("."),
    }).catch(() => {});
  };
  if (!dnt) {
    $('[data-step="signup"]').search = new URLSearchParams({
      utm_source: "marketlab", utm_medium: "template", utm_campaign: "review", utm_content: source,
    }).toString();
    if (source !== "direct") {
      $('.back').search = "?utm_source=" + source;
      $('[data-step="install"]').search = "?template=ai&utm_source=" + source;
    }
  }
  document.querySelectorAll("[data-step]").forEach(link =>
    link.addEventListener("click", () => track(link.dataset.step)));
  track("open");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        track("read");
        observer.disconnect();
      }
    });
    observer.observe($("#continue"));
  }

  // lookup.js tracks the active desktop link, even when that sidebar is hidden.
  const menu = $("#menu"), contents = $("#contents");
  const directory = [...document.querySelectorAll("aside a, #menu a, nav a")];
  const updateDirectory = () => {
    const hash = $("aside a.active")?.hash || "#top";
    const shortcut = $("nav a[href='" + hash + "']") || contents;
    for (const item of [...directory, contents]) {
      if (item === shortcut || item.hash === hash) item.setAttribute("aria-current", "location");
      else item.removeAttribute("aria-current");
    }
  };
  new MutationObserver(updateDirectory).observe($("aside"), {
    attributes: true, attributeFilter: ["class"], subtree: true,
  });
  $('aside a[href="#top"]').classList.add("active");
  contents.hidden = false;
  contents.addEventListener("click", () => menu.showModal());
  $("#menu [data-close]").addEventListener("click", () => menu.close());
  for (const link of directory) {
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (menu.open) menu.close();
      const section = document.getElementById(link.hash.slice(1));
      const target = section.querySelector(":scope > summary, :scope > .search #query") || section;
      if (target === section) target.tabIndex = -1;
      requestAnimationFrame(() => target.focus({ preventScroll: true }));
    });
  }
  $("#query").addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) $("#matches a")?.click();
  });
  const headings = $("#sec7 table").tHead.rows[0].cells;
  for (const cell of document.querySelectorAll("#sec7 td:not(:first-child)")) {
    cell.dataset.column = headings[cell.cellIndex].textContent;
  }
  // Both miniature lines reuse the corresponding report series.
  const lines = document.querySelectorAll("#sec1 figure polyline");
  document.querySelectorAll(".hero .metrics div:nth-child(-n+2) b").forEach((value, index) => {
    const line = lines[index];
    if (!line) return;
    const { x, y, width, height } = line.getBBox();
    const spark = document.createElementNS(line.namespaceURI, "svg");
    spark.setAttribute("class", "spark");
    spark.setAttribute("aria-hidden", "true");
    spark.setAttribute("preserveAspectRatio", "none");
    spark.setAttribute("viewBox", [x, y - 4, width, height + 8].join(" "));
    const trace = line.cloneNode();
    trace.setAttribute("stroke", "currentColor");
    trace.setAttribute("stroke-width", "1.4");
    trace.setAttribute("vector-effect", "non-scaling-stroke");
    spark.append(trace);
    value.append(spark);
  });

  const schedule = $("#schedule"), channel = $("#channel"), at = $("#at"), commands = $("#commands");
  document.querySelectorAll("[data-schedule]").forEach(button => {
    button.hidden = false;
    button.addEventListener("click", () => schedule.showModal());
  });
  $("#close").addEventListener("click", () => schedule.close());
  for (const dialog of [schedule, menu]) {
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
        dialog.close();
      }
    });
  }
  const channels = {
    weixin: "个人微信通过 Server 酱 Turbo 服务号接收。先绑定微信，在本机设置 SERVERCHAN_SEND_KEY。",
    wecom: "在目标企业微信群添加机器人，在本机设置 WECOM_WEBHOOK_URL。",
    feishu: "在飞书群添加机器人，在本机设置 FEISHU_WEBHOOK_URL。开启签名时另设 FEISHU_SIGNING_SECRET。",
  };
  function reset() {
    commands.hidden = true;
    $("#credential").textContent = channels[channel.value];
    $("#commands [role=status]").textContent = "";
  }
  reset();
  $("#setup").addEventListener("input", reset);
  $("#setup").addEventListener("submit", event => {
    event.preventDefault();
    if (!Object.hasOwn(channels, channel.value) || !/^(?:1[5-9]|2[0-3]):[0-5]\d$/.test(at.value) || at.value < "15:10") return;
    const base = 'python -m quantdash_alerts recap --dir "/path/to/reports" --channel ' + channel.value;
    $("#preview").textContent = base;
    $("#send").textContent = base + " --at " + at.value + " --send";
    commands.hidden = false;
    const instructions = $("#commands h3");
    instructions.focus({ preventScroll: true });
    instructions.scrollIntoView({ block: "start", container: "nearest" });
    track("schedule");
  });
  document.querySelectorAll("[data-copy]").forEach(button => {
    button.hidden = false;
    button.addEventListener("click", async () => {
      const text = document.getElementById(button.dataset.copy);
      const status = button.closest("#commands, #continue").querySelector("[role=status]");
      try {
        await navigator.clipboard.writeText(text.textContent);
        status.textContent = button.dataset.copy === "task" ? "已复制任务。" : "已复制命令，尚未执行。";
      } catch {
        const range = document.createRange();
        range.selectNodeContents(text);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = "请手动复制选中的内容。";
      }
    });
  });
})();
