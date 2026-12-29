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
    button.addEventListener("click", () => {
      opener = button;
      setup.reset();
      schedule.showModal();
      render("loading");
      request("list", {});
    });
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
  const setup = $("#setup"), settings = $("#settings"), desc = $("#schedule-desc");
  const target = $("#target"), secret = $("#sign-key"), code = $("#code");
  const primary = $("#submit-setup"), alternate = $("#alternate"), notice = $("#schedule-status");
  const trial = $("#trial"), startTrial = $("#trial-start"), refreshTrial = $("#trial-refresh"), cancelTrial = $("#trial-cancel");
  const labels = Object.fromEntries(Array.from(channel.options, option => [option.value, option.text]));
  const localHints = {
    weixin: "在 Server酱 Turbo 确认微信服务号为接收通道，复制 SendKey。",
    wecom: "在企业微信内部群的「消息推送」中添加自定义消息推送，复制 Webhook。",
    feishu: "在目标飞书群添加自定义机器人。若启用关键词，加入 QuantDash。",
  };
  const localKeys = {
    weixin: "SERVERCHAN_SEND_KEY", wecom: "WECOM_WEBHOOK_URL",
    feishu: "FEISHU_WEBHOOK_URL，开启签名时另设 FEISHU_SIGNING_SECRET",
  };
  const states = {
    ready: "等待首次推送", sent: "上次推送已获平台接收", unknown: "上次推送结果未确认，请查看接收端",
    rejected: "平台拒收，请检查接收方设置", no_data: "上次未取得当日数据，已跳过", pending: "正在等待当日数据",
  };
  const buttons = {
    loading: ["读取中…", "本机命令"], offline: ["重新连接", "本机命令"],
    connect: ["发送验证码", "本机命令"], verify: ["确认订阅", "重新填写"],
    manage: ["保存时间", "本机命令"], remove: ["确认取消订阅", "返回"],
    local: ["生成本机命令", "在线订阅"],
  };
  const date = new Intl.DateTimeFormat("zh-CN", {
    timeZone:"Asia/Shanghai", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23",
  });
  const trialDate = new Intl.DateTimeFormat("zh-CN", {
    timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit",
    hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23",
  });
  const trialStates = {
    queued:"已排队，稍后请手动刷新状态。", sent:"平台已受理，请在接收端核对编号确认送达。",
    unknown:"结果未确认，请在接收端核对编号。", rejected:"平台拒收，请检查接收方设置。",
    cancelled:"已撤销，可重新排队。", expired:"已过期，未发送。",
  };
  // A failed response can still mean the server accepted the request. Require a
  // fresh snapshot before allowing another mutation on that channel.
  const needsRefresh = new Set();
  let snapshot, mode, pending, opener;
  const current = () => snapshot?.items.find(item => item.channel === channel.value);
  const clear = () => { target.value = secret.value = code.value = ""; };
  const announce = (message = "", error = false) => {
    notice.textContent = message;
    notice.classList.toggle("error", error);
  };
  function lock() {
    settings.disabled = !!pending || mode === "offline" || mode === "loading";
    alternate.disabled = primary.disabled = !!pending || mode === "loading";
  }
  function renderTrial(item) {
    trial.hidden = mode !== "manage" || !item?.active;
    const job = !trial.hidden && item.trial?.channel === item.channel ? item.trial : null;
    const stale = !trial.hidden && needsRefresh.has(item.channel);
    startTrial.disabled = trial.hidden || stale || job?.state === "queued";
    cancelTrial.disabled = trial.hidden || stale || job?.state !== "queued";
    $("#trial-state").classList.toggle("error", stale || ["unknown","rejected","expired"].includes(job?.state));
    $("#trial-state").textContent = stale ? "请刷新状态，确认上次操作结果。" :
      job ? trialStates[job.state] || "结果未确认。" : "暂无试推记录。验证码仅用于验证接收方。";
    $("#trial-detail").textContent = job ? "编号 " + job.id + " · 计划时间 " + trialDate.format(job.due) + "（北京时间）" : "";
  }
  function render(next, keepPosition = false) {
    mode = next;
    clear();
    announce();
    const item = current();
    const provider = channel.value;
    const local = next === "local";
    const changing = next === "connect" || next === "verify";
    for (const option of channel.options) {
      const entry = snapshot?.items.find(row => row.channel === option.value);
      option.text = labels[option.value] + (entry && !local ? (entry.active ? " · 已订阅" : " · 已暂停") : "");
    }
    if (!keepPosition) $(".schedule-body").scrollTop = 0;
    $("#connect").hidden = target.disabled = next !== "connect";
    $("#signing").hidden = secret.disabled = next !== "connect" || provider !== "feishu";
    $("#verification").hidden = code.disabled = next !== "verify";
    $("#manage").hidden = next !== "manage";
    renderTrial(item);
    $("#delete-note").hidden = next !== "remove";
    at.disabled = next === "remove";
    $("#access-note").hidden = !changing && next !== "manage";
    $("#replace-note").hidden = !item || !changing;
    $("#local-guide").hidden = !local;
    commands.hidden = true;
    $("#commands [role=status]").textContent = "";
    $("#target-label").textContent = provider === "weixin" ? "AppKey 或 SendKey" : labels[provider] + "群 Webhook";
    target.placeholder = provider === "weixin" ? "粘贴 SCT 开头的密钥" : "粘贴完整的 https:// 地址";
    for (const guide of document.querySelectorAll("#provider-help [data-provider]")) {
      guide.hidden = guide.dataset.provider !== provider;
    }
    $("#credential").textContent = localHints[provider] + "在本机设置 " + localKeys[provider] + "。";
    const [main, secondary] = buttons[next];
    primary.textContent = item && next === "verify" ? "确认替换订阅" : main;
    alternate.textContent = item && next === "connect" ? "返回" : secondary;
    primary.classList.toggle("danger", next === "remove");
    if (next === "loading") desc.textContent = "正在读取本浏览器的订阅…";
    else if (next === "offline") desc.textContent = "暂时无法连接推送服务，请稍后重试。";
    else if (local) desc.textContent = "本机模式需要自行运行命令，量研台不会代发。";
    else {
      desc.textContent = snapshot.automatic
        ? "自动推送收盘摘要。暂无正式复盘时，发送三大指数与沪深成交额。"
        : "由量研台自动推送收盘摘要。当前依赖管理员上传当日正式复盘，未就绪时不会发送教学样例。";
      if (next === "manage") {
        $("#next-run").textContent = item.active ? "下次检查 " + date.format(item.due) + "（北京时间）" : "推送已暂停";
        $("#latest").textContent = (states[item.state] || "暂无推送记录") + (snapshot.reportReady ? " · 今日摘要已就绪" : "");
        $("#pause").textContent = item.active ? "暂停" : "恢复推送";
      }
    }
    lock();
  }
  function showChannel() {
    const item = current();
    at.value = item?.at || "18:30";
    render(item ? "manage" : "connect");
  }
  function enterCode(unknown) {
    render("verify");
    const source = channel.value === "weixin"
      ? "在微信中点开「方糖 Connect」消息卡片查看验证码。"
      : "在接收推送的" + labels[channel.value] + "群中查看验证码。";
    $("#verify-note").textContent = (unknown ? "平台未确认接收。" : "") + source + "请在 10 分钟内填写。";
  }
  async function request(op, payload) {
    if (pending) return;
    const replacing = op === "confirm" && Boolean(current());
    const managingTrial = mode === "manage" && ["list", "trial", "cancel-trial"].includes(op);
    const unsaved = managingTrial && at.value !== current()?.at;
    const controller = new AbortController();
    pending = controller;
    lock();
    announce(managingTrial ? "正在更新试推状态…" : op === "verify" ? "正在发送验证码…" : op === "list" ? "" : "正在保存…");
    let focus;
    try {
      const response = await fetch("/api/subscriptions/" + op, {
        method:"POST", credentials:"same-origin", mode:"same-origin", cache:"no-store", redirect:"error",
        headers: { "X-QuantDash-Client":"lab", "Content-Type":"application/json" },
        signal:AbortSignal.any([controller.signal, AbortSignal.timeout(16000)]),
        body:JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (!schedule.open || controller.signal.aborted) return;
      if (!response.ok) {
        if (managingTrial) {
          if (op !== "list" && response.status !== 429) needsRefresh.add(channel.value);
          renderTrial(current());
        } else if (op === "list") render("offline");
        else if (op === "confirm" && response.status === 410) render("connect");
        announce(typeof data?.error === "string" ? data.error : "暂时无法完成操作，请重试。", true);
        focus = managingTrial ? refreshTrial : mode === "verify" ? code : mode === "connect" ? target : primary;
      } else if (op === "verify") {
        enterCode(data?.verification !== "sent");
        focus = code;
      } else {
        if (!Array.isArray(data?.items)) throw Error("Invalid response");
        snapshot = data;
        needsRefresh.clear();
        if (managingTrial && current()) {
          if (!unsaved) at.value = current().at;
          render("manage", true);
          if (!current().active) announce("订阅已暂停，恢复后可试推。");
          else if (unsaved) announce("试推状态已更新，推送时间尚未保存。");
          else if (op === "list") announce("已刷新试推状态。");
          focus = current().active ? refreshTrial : at;
          return;
        }
        if (op === "list" && !managingTrial && snapshot.items.length) channel.value = snapshot.items[0].channel;
        showChannel();
        if (managingTrial) announce("这个渠道已取消订阅。");
        if (op === "confirm") {
          track(replacing ? "replace" : "confirm");
          announce("已订阅，可关闭页面。");
        } else if (op === "delete") announce("已取消订阅并删除推送凭据。");
        else if (op === "update") announce(current()?.active ? "已保存推送设置。" : "已暂停推送。");
        focus = op === "list" || op === "delete" ? channel : at;
      }
    } catch {
      if (!schedule.open || controller.signal.aborted) return;
      if (managingTrial) {
        if (op !== "list") needsRefresh.add(channel.value);
        renderTrial(current());
        announce("暂时无法确认试推状态，请手动刷新。", true);
        focus = refreshTrial;
        return;
      }
      if (op === "list") render("offline");
      else if (op === "verify") enterCode(true);
      announce(op === "verify" ? "未确认发送结果，收到验证码后仍可尝试验证。" : "未能确认结果，请重新打开查看。", true);
      focus = op === "verify" ? code : primary;
    } finally {
      if (pending === controller) {
        pending = null;
        lock();
        focus?.focus({ preventScroll:true });
        if (focus === target || focus === code) focus.scrollIntoView({ block:"nearest", container:"nearest" });
      }
    }
  }

  channel.addEventListener("change", () => mode === "local" ? render("local") : showChannel());
  at.addEventListener("input", () => { commands.hidden = true; announce(); });
  $("#already").addEventListener("click", () => { enterCode(false); code.focus(); });
  $("#replace").addEventListener("click", () => { render("connect"); target.focus(); });
  $("#remove").addEventListener("click", () => { render("remove"); alternate.focus(); });
  startTrial.addEventListener("click", () => {
    if (mode === "manage" && current()?.active && !startTrial.disabled) request("trial", { channel:channel.value });
  });
  refreshTrial.addEventListener("click", () => {
    if (mode === "manage" && current()?.active) request("list", {});
  });
  cancelTrial.addEventListener("click", () => {
    const job = current()?.trial;
    if (mode === "manage" && current()?.active && !cancelTrial.disabled && job?.state === "queued")
      request("cancel-trial", { channel:channel.value, id:job.id });
  });
  $("#pause").addEventListener("click", () => {
    const item = current();
    request("update", { channel:channel.value, at:item.at, active:!item.active });
  });
  alternate.addEventListener("click", () => {
    if (mode === "local") { render("loading"); request("list", {}); return; }
    if (mode === "verify") render("connect");
    else if (mode === "remove" || (mode === "connect" && current())) showChannel();
    else render("local");
    channel.focus();
  });
  setup.addEventListener("submit", event => {
    event.preventDefault();
    if (pending) return;
    const provider = channel.value;
    if (mode === "offline") { render("loading"); request("list", {}); return; }
    if (!Object.hasOwn(labels, provider) || !/^(?:1[5-9]|2[0-3]):[0-5]\d$/.test(at.value) || at.value < "15:10") return;
    if (mode === "connect") {
      const input = { channel:provider, at:at.value, target:target.value.trim() };
      if (provider === "feishu" && secret.value.trim()) input.secret = secret.value.trim();
      request("verify", input);
    } else if (mode === "verify") request("confirm", { channel:provider, at:at.value, code:code.value });
    else if (mode === "manage") request("update", { channel:provider, at:at.value, active:!!current().active });
    else if (mode === "remove") request("delete", { channel:provider });
    else if (mode === "local") {
      const base = 'python -m quantdash_alerts recap --dir "/path/to/reports" --channel ' + provider;
      $("#preview").textContent = base;
      $("#send").textContent = base + " --at " + at.value + " --send";
      commands.hidden = false;
      const instructions = $("#commands h3");
      instructions.focus({ preventScroll:true });
      instructions.scrollIntoView({ block:"start", container:"nearest" });
      track("command");
    }
  });
  function clearDialog() {
    pending?.abort();
    pending = snapshot = null;
    clear();
  }
  schedule.addEventListener("close", () => {
    clearDialog();
    opener?.focus({ preventScroll:true });
  });
  window.addEventListener("pagehide", () => { clearDialog(); schedule.close(); });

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
  if (location.hash === "#subscribe") {
    history.replaceState(null, "", location.pathname + location.search);
    $(".review-bar [data-schedule]").click();
  }
})();
