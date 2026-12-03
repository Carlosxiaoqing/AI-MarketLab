"""复制到量研台 Python 编辑器运行，使用本页勾选提供的行情密钥。"""
import os

import numpy as np
import pandas as pd
from quantdash import QuantDash


# 新旧密钥变量均受页面“本次代码使用行情密钥”选项控制。
API_KEY = (os.getenv("MARKETLAB_API_KEY") or os.getenv("QUANTDASH_API_KEY") or "").strip()
if not API_KEY:
    raise RuntimeError("未读取到行情密钥，请在页面设置密钥并勾选“本次代码使用行情密钥”。")
qd = QuantDash(api_key=API_KEY)


def calculate_indicators(df: pd.DataFrame) -> pd.DataFrame:
    """沿用原来的 MA、量比和 RSI 评分口径。"""
    df = df.copy()
    df["ma5"] = df["close"].rolling(5).mean()
    df["ma10"] = df["close"].rolling(10).mean()
    df["ma20"] = df["close"].rolling(20).mean()
    df["vol_ma5"] = df["volume"].rolling(5).mean()
    df["vol_ratio"] = df["volume"] / (df["vol_ma5"] + 1e-9)

    delta = df["close"].diff()
    gain = delta.where(delta > 0, 0).rolling(14).mean()
    loss = (-delta.where(delta < 0, 0)).rolling(14).mean()
    rs = gain / (loss + 1e-9)
    df["rsi"] = 100 - 100 / (1 + rs)
    return df


def evaluate_stock(symbol: str, debug: bool = False) -> dict | None:
    try:
        # SDK 默认返回列式字典。先转换，再计算行数；保留原策略的前复权。
        # 自行转换也避免 SDK 为 DataFrame 的名称列额外请求标的资料。
        data = qd.klines.get(
            symbol=symbol,
            period="1d",
            count=60,
            adjust="forward",
            to_dataframe=False,
        )
        df = pd.DataFrame(data)
        if len(df) < 20:
            print(f"[{symbol}] 数据不足：实际返回 {len(df)} 根 K 线，至少需要 20 根。")
            return None

        df.columns = df.columns.str.lower()
        required = {"timestamp", "close", "volume"}
        missing = required.difference(df.columns)
        if missing:
            raise ValueError("接口返回缺少字段：" + ", ".join(sorted(missing)))
        for column in required:
            df[column] = pd.to_numeric(df[column], errors="raise")
        if not np.isfinite(df[list(required)].to_numpy(dtype=float)).all():
            raise ValueError("行情的时间、收盘价或成交量含空值或非有限数值。")
        if (df["close"] <= 0).any() or (df["volume"] < 0).any():
            raise ValueError("行情含非正收盘价或负成交量。")

        # 滚动指标必须按行情时间从旧到新计算。
        df = df.sort_values("timestamp").reset_index(drop=True)
        df = calculate_indicators(df)
        latest, prev = df.iloc[-1], df.iloc[-2]
        score, reasons = 0, []

        if latest["ma5"] > latest["ma10"] > latest["ma20"]:
            score += 30
            reasons.append("MA多头排列")
        elif latest["close"] > latest["ma5"] > latest["ma10"]:
            score += 15
            reasons.append("短线偏强")

        if latest["close"] >= latest["ma5"]:
            score += 15
            reasons.append("站稳MA5")

        today_return = (latest["close"] - prev["close"]) / prev["close"] * 100
        if today_return > 0:
            score += min(int(today_return * 5), 25)
            reasons.append(f"红盘(+{today_return:.2f}%)")
        else:
            reasons.append(f"绿盘({today_return:.2f}%)")

        vol_ratio = latest["vol_ratio"]
        if vol_ratio >= 1.2:
            score += 20
            reasons.append(f"放量(量比:{vol_ratio:.2f})")
        elif vol_ratio >= 0.8:
            score += 10
            reasons.append(f"平量(量比:{vol_ratio:.2f})")

        rsi_val = latest["rsi"]
        if 50 <= rsi_val <= 75:
            score += 10
            reasons.append(f"RSI强势区({rsi_val:.1f})")

        if debug:
            print(f"[{symbol}] 成功：{len(df)} 根 K 线，综合得分 {score}。")
        return {
            "代码": symbol,
            "最新收盘价": round(latest["close"], 2),
            "涨跌幅(%)": round(today_return, 2),
            "量比": round(vol_ratio, 2),
            "RSI": round(rsi_val, 1) if pd.notna(rsi_val) else 0.0,
            "综合得分": score,
            "技术特征": " | ".join(reasons),
        }
    except Exception as error:
        # 失败详情始终可见；debug 只控制成功详情，避免再次隐藏真正原因。
        detail = str(error).replace(API_KEY, "[密钥已隐藏]")
        print(f"[{symbol}] 查询或处理失败：{type(error).__name__}: {detail}")
        return None


def screen_top_stocks(candidate_pool: list, top_n: int = 10, debug: bool = False) -> pd.DataFrame:
    print(f"🚀 开始扫描候选池（共 {len(candidate_pool)} 只标的）...")
    results = []
    for symbol in candidate_pool:
        result = evaluate_stock(symbol, debug=debug)
        if result is not None:
            results.append(result)

    print(f"扫描完成：成功 {len(results)} 只，失败或数据不足 {len(candidate_pool) - len(results)} 只。")
    if not results:
        # 抛出错误，让页面正确显示运行失败，而不是显示空结果且“执行成功”。
        raise RuntimeError("没有可评分的标的，请查看上方逐股详情，区分认证、权限、限流和数据不足。")
    return pd.DataFrame(results).sort_values(
        by=["综合得分", "涨跌幅(%)", "量比"],
        ascending=[False, False, False],
    ).head(top_n).reset_index(drop=True)


if __name__ == "__main__":
    sample_pool = [
        "600519.SH", "000858.SZ", "300750.SZ", "601318.SH",
        "002594.SZ", "600036.SH", "300059.SZ", "002475.SZ",
        "601899.SH", "601012.SH", "000333.SZ", "600900.SH",
        "002415.SZ", "600438.SH", "601111.SH", "300274.SZ",
    ]
    top_stocks = screen_top_stocks(sample_pool, top_n=10, debug=True)
    print("\n" + "=" * 90)
    print("📈 候选池技术评分 Top 10（基于接口返回的最近日线）：")
    print("=" * 90)
    pd.set_option("display.max_columns", None)
    pd.set_option("display.width", 1000)
    pd.set_option("display.unicode.ambiguous_as_wide", True)
    pd.set_option("display.unicode.east_asian_width", True)
    print(top_stocks.to_string(index=False))
