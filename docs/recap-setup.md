# 订阅每日收盘摘要

打开[量研台定时推送](https://quantdash-marketlab.pages.dev/review/#subscribe)，选择接收渠道和北京时间。一次配置一个渠道。下方截图使用空表单和模拟数据。

## 个人微信

1. 微信扫码登录 [Server酱 Turbo](https://sct.ftqq.com/)，关注「方糖 Connect」。
2. 在「消息通道」确认只选了[微信服务号](https://sct.ftqq.com/docs/channels/service-account/)。量研台使用账号的默认通道，勾选多个通道时，验证码也可能发到其他地方。
3. 在「Key 与在线测试」为量研台创建[应用子密钥 AppKey](https://sct.ftqq.com/docs/developers/partner/)，复制到量研台。已有的 SCT 开头的 SendKey 也可以用。

<details>
<summary>查看个人微信配置截图</summary>

![个人微信的三个步骤和密钥输入框](images/recap/guide-weixin-1280.png)

</details>

## 企业微信群

1. 打开要接收推送的内部群，点右上角「…」→「消息推送」。
2. 添加「自定义消息推送」，填写名称并保存。
3. 复制完整的 Webhook 地址，粘贴到量研台。已有机器人的地址由创建者查看。[腾讯图解](https://cloud.tencent.com/document/product/1759/128391)

<details>
<summary>查看企业微信配置截图</summary>

![手机上选择企业微信并填写群 Webhook](images/recap/guide-wecom-390.png)

</details>

## 飞书群

1. 在飞书电脑端打开目标群，点「…」→「设置」→「群机器人」。
2. 点「添加机器人」→「自定义机器人」，复制完整的 Webhook 到量研台。
3. 开启签名校验时一并填写签名密钥。使用关键词时加上 `QuantDash`。[飞书图解](https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot?lang=zh-CN)

<details>
<summary>查看飞书配置截图</summary>

![飞书群 Webhook 和可选签名密钥输入框](images/recap/guide-feishu-1280.png)

</details>

## 确认订阅并试推

点「发送验证码」，在 10 分钟内输入六位数字，点「确认订阅」。个人微信要点开「方糖 Connect」消息卡片看正文。群机器人的验证码和摘要会发到群里，发送前请核对接收群。

点「2 分钟后试推」，到点后点「刷新状态」。用页面上的编号和收到的消息核对。显示「平台已受理」时还需要在微信或群里确认实收。

<details>
<summary>查看验证码和试推入口</summary>

<img src="images/recap/verify-weixin-390.png" width="320" alt="在微信消息卡片中查看验证码后确认订阅">
<img src="images/recap/trial-ready-390.png" width="320" alt="已订阅渠道的试推、刷新和撤销按钮">

</details>

回到原浏览器的[定时推送](https://quantdash-marketlab.pages.dev/review/#subscribe)，可改时间、暂停或取消。换设备或清除 Cookie 后需要重新验证。
